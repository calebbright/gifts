// Run with: npm test   (node --test, no extra packages)
// The direct Entra sign-in reference (src/entra.js). Tokens are signed with a local key; the Entra keys and token
// endpoints are stubbed, so nothing leaves the machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  handleEntraAuth,
  entraSession,
  verifyEntraIdToken,
  seal,
  ENTRA_AUTHORIZE_URL,
  ENTRA_KEYS_URL,
  ENTRA_TOKEN_URL,
  FLOW_COOKIE,
  SESSION_COOKIE,
} from '../src/entra.js';

const TTA = 'd87e3b32-9e6d-4bba-9733-6af3397b627e';
const OTHER_TENANT = '11111111-2222-3333-4444-555555555555';
const CLIENT_ID = '99999999-8888-7777-6666-555555555555';
const ORIGIN = 'https://app.test';
const realFetch = globalThis.fetch;
const kid = 'entra-test-key';
let keyPair;
// What the stubbed token endpoint answers with. Each test sets it.
let tokenAnswer;
let tokenRequests = [];

const env = {
  ENTRA_CLIENT_ID: CLIENT_ID,
  ENTRA_CLIENT_SECRET: 'test-secret',
  SESSION_KEY: 'a-test-session-key-that-is-long-enough-1234',
};

function b64url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

async function signToken(payload, headerExtra = {}, privateKey = keyPair.privateKey) {
  const header = b64url(Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid, ...headerExtra })));
  const body = b64url(Buffer.from(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(`${header}.${body}`));
  return `${header}.${body}.${b64url(new Uint8Array(signature))}`;
}

// A TTA member's ID token, with the optional claims acct and upn added on the app registration.
function idClaims(nonce, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    aud: CLIENT_ID,
    iss: `https://login.microsoftonline.com/${TTA}/v2.0`,
    iat: now,
    nbf: now,
    exp: now + 3600,
    ver: '2.0',
    tid: TTA,
    oid: '00000000-0000-0000-0000-0000000000aa',
    acct: 0,
    upn: 'staff@thinktechnology.com.au',
    preferred_username: 'Staff@ThinkTechnology.com.au',
    name: 'Staff Member',
    nonce,
    ...extra,
  };
}

function setCookies(res) {
  return res.headers.getSetCookie();
}

function cookieValue(res, name) {
  const line = setCookies(res).find((c) => c.startsWith(`${name}=`));
  return line ? line.slice(name.length + 1).split(';')[0] : null;
}

// Starts a sign-in. Returns the redirect, its query and the flow cookie.
async function startLogin(path = '/auth/login?return_to=%2Fadmin%2Fsettings') {
  const res = await handleEntraAuth(new Request(`${ORIGIN}${path}`), env);
  const location = new URL(res.headers.get('Location'));
  return { res, location, params: location.searchParams, flow: cookieValue(res, FLOW_COOKIE) };
}

// Runs a whole sign-in. makeToken(nonce) builds the id_token the token endpoint returns.
async function signIn(makeToken, { state, flow } = {}) {
  const login = await startLogin();
  tokenAnswer = { status: 200, body: { id_token: await makeToken(login.params.get('nonce')) } };
  const s = state ?? login.params.get('state');
  const cookie = flow === undefined ? `${FLOW_COOKIE}=${login.flow}` : flow;
  const headers = cookie ? { Cookie: cookie } : {};
  return handleEntraAuth(new Request(`${ORIGIN}/auth/callback?code=the-code&state=${encodeURIComponent(s)}`, { headers }), env);
}

before(async () => {
  keyPair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  // Entra publishes extra fields (x5c, issuer); only n and e are used.
  const jwk = { ...(await crypto.subtle.exportKey('jwk', keyPair.publicKey)), kid, use: 'sig', x5c: ['ignored'], issuer: `https://login.microsoftonline.com/${TTA}/v2.0` };
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === ENTRA_KEYS_URL) return Response.json({ keys: [jwk] });
    if (url === ENTRA_TOKEN_URL) {
      tokenRequests.push({ init, body: new URLSearchParams(String(init.body)) });
      return Response.json(tokenAnswer.body, { status: tokenAnswer.status });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
});

after(() => {
  globalThis.fetch = realFetch;
});

test('login goes to the TTA tenant only, with PKCE S256, state and nonce in a sealed cookie', async () => {
  const { res, location, params, flow } = await startLogin();
  assert.equal(res.status, 302);
  assert.equal(`${location.origin}${location.pathname}`, ENTRA_AUTHORIZE_URL);
  assert.equal(location.pathname, `/${TTA}/oauth2/v2.0/authorize`);
  assert.doesNotMatch(location.href, /\/(common|organizations|consumers)\//);
  assert.equal(params.get('client_id'), CLIENT_ID);
  assert.equal(params.get('response_type'), 'code');
  assert.equal(params.get('response_mode'), 'query');
  assert.equal(params.get('redirect_uri'), `${ORIGIN}/auth/callback`);
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.match(params.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/);
  assert.match(params.get('state'), /^[A-Za-z0-9_-]{43}$/);
  assert.match(params.get('nonce'), /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(params.get('state'), params.get('nonce'));

  const line = setCookies(res).find((c) => c.startsWith(`${FLOW_COOKIE}=`));
  for (const attr of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=600']) assert.ok(line.includes(attr), attr);
  // Sealed: neither the state, the nonce nor the verifier can be read from the cookie.
  assert.ok(!flow.includes(params.get('state')));
  assert.ok(!Buffer.from(flow.split('.')[1], 'base64url').toString('latin1').includes(params.get('nonce')));
});

test('a TTA member signs in, the code is redeemed on the server with the PKCE verifier, and the session works', async () => {
  tokenRequests = [];
  const res = await signIn((nonce) => signToken(idClaims(nonce)));
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), '/admin/settings');

  assert.equal(tokenRequests.length, 1);
  const body = tokenRequests[0].body;
  assert.equal(body.get('grant_type'), 'authorization_code');
  assert.equal(body.get('code'), 'the-code');
  assert.equal(body.get('client_secret'), 'test-secret');
  assert.match(body.get('code_verifier'), /^[A-Za-z0-9_-]{43}$/);

  const line = setCookies(res).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  for (const attr of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=3600']) assert.ok(line.includes(attr), attr);
  assert.ok(setCookies(res).some((c) => c.startsWith(`${FLOW_COOKIE}=;`) && c.includes('Max-Age=0')), 'flow cookie cleared');

  const session = cookieValue(res, SESSION_COOKIE);
  const person = await entraSession(new Request(`${ORIGIN}/api/me`, { headers: { Cookie: `${SESSION_COOKIE}=${session}` } }), env);
  assert.deepEqual(person, {
    id: `${TTA}.00000000-0000-0000-0000-0000000000aa`,
    tenantId: TTA,
    objectId: '00000000-0000-0000-0000-0000000000aa',
    email: 'staff@thinktechnology.com.au',
    name: 'Staff Member',
  });
});

test('guests, other tenants and missing claims are refused', async () => {
  const cases = {
    'guest acct 1': { acct: 1 },
    'guest acct "1"': { acct: '1' },
    'guest from another tenant (idp)': { idp: `https://sts.windows.net/${OTHER_TENANT}/` },
    'personal Microsoft account (idp live.com)': { idp: 'live.com' },
    'email one-time passcode guest (idp mail)': { idp: 'mail' },
    '#EXT# in upn': { upn: 'person_othercorp.example#EXT#@thinktechnology.onmicrosoft.com' },
    '#EXT# in preferred_username': { preferred_username: 'person_othercorp.example#EXT#@thinktechnology.com.au' },
    '#EXT# in email': { email: 'person_othercorp.example#EXT#@thinktechnology.com.au' },
    'another tenant': { tid: OTHER_TENANT },
    'missing tid': { tid: undefined },
    'missing oid': { oid: undefined },
    'empty oid': { oid: '' },
    'missing acct': { acct: undefined },
    'email outside TTA': { preferred_username: 'person@othercorp.example' },
    'two @': { preferred_username: 'two@at@thinktechnology.com.au' },
    'sub-domain': { preferred_username: 'staff@sub.thinktechnology.com.au' },
    'no user name': { preferred_username: undefined },
  };
  for (const [label, extra] of Object.entries(cases)) {
    const res = await signIn((nonce) => signToken(idClaims(nonce, extra)));
    assert.equal(res.status, 401, label);
    assert.equal(cookieValue(res, SESSION_COOKIE), null, label);
  }
});

test('a member whose idp names the TTA tenant is still staff', async () => {
  for (const idp of [`https://sts.windows.net/${TTA}/`, `https://login.microsoftonline.com/${TTA}/v2.0`]) {
    assert.equal((await signIn((nonce) => signToken(idClaims(nonce, { idp })))).status, 302, idp);
  }
});

test('a forged or wrong ID token is refused', async () => {
  const now = Math.floor(Date.now() / 1000);
  const otherKey = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const cases = {
    'wrong aud': (n) => signToken(idClaims(n, { aud: 'another-app' })),
    'wrong iss (v1 issuer)': (n) => signToken(idClaims(n, { iss: `https://sts.windows.net/${TTA}/` })),
    'wrong iss (another tenant)': (n) => signToken(idClaims(n, { iss: `https://login.microsoftonline.com/${OTHER_TENANT}/v2.0`, tid: OTHER_TENANT })),
    'wrong iss (common)': (n) => signToken(idClaims(n, { iss: 'https://login.microsoftonline.com/common/v2.0' })),
    expired: (n) => signToken(idClaims(n, { exp: now - 10 })),
    'nbf an hour ahead': (n) => signToken(idClaims(n, { nbf: now + 3600 })),
    'alg HS256': (n) => signToken(idClaims(n), { alg: 'HS256' }),
    'alg none': async (n) => {
      const t = await signToken(idClaims(n), { alg: 'none' });
      return `${t.split('.').slice(0, 2).join('.')}.`;
    },
    'signed by another key': (n) => signToken(idClaims(n), {}, otherKey.privateKey),
    'unknown kid': (n) => signToken(idClaims(n), { kid: 'made-up' }),
    'nonce mismatch': () => signToken(idClaims('another-nonce')),
    'no nonce': (n) => signToken(idClaims(n, { nonce: undefined })),
    malformed: () => 'a.b.c',
  };
  for (const [label, makeToken] of Object.entries(cases)) {
    const res = await signIn(makeToken);
    assert.equal(res.status, 401, label);
    assert.equal(cookieValue(res, SESSION_COOKIE), null, label);
  }
});

test('a bad or missing state, a missing or forged flow cookie, or an Entra error is refused before the code is used', async () => {
  tokenRequests = [];
  const good = (nonce) => signToken(idClaims(nonce));
  assert.equal((await signIn(good, { state: 'not-the-state' })).status, 401, 'bad state');
  assert.equal((await signIn(good, { state: '' })).status, 401, 'no state');
  assert.equal((await signIn(good, { flow: null })).status, 401, 'no flow cookie');
  assert.equal((await signIn(good, { flow: `${FLOW_COOKIE}=AAAA.BBBB` })).status, 401, 'forged flow cookie');
  // A cookie sealed for the session cannot pass as a flow cookie.
  const wrongPurpose = await seal(env, SESSION_COOKIE, { state: 'x', nonce: 'y', verifier: 'z', exp: Math.floor(Date.now() / 1000) + 600 });
  assert.equal((await signIn(good, { state: 'x', flow: `${FLOW_COOKIE}=${wrongPurpose}` })).status, 401, 'session sealed cookie as flow');
  assert.equal(tokenRequests.length, 0);

  const login = await startLogin();
  const error = await handleEntraAuth(new Request(`${ORIGIN}/auth/callback?error=access_denied&state=${login.params.get('state')}`, {
    headers: { Cookie: `${FLOW_COOKIE}=${login.flow}` },
  }), env);
  assert.equal(error.status, 401);

  tokenAnswer = { status: 400, body: { error: 'invalid_grant' } };
  const refused = await handleEntraAuth(new Request(`${ORIGIN}/auth/callback?code=x&state=${login.params.get('state')}`, {
    headers: { Cookie: `${FLOW_COOKIE}=${login.flow}` },
  }), env);
  assert.equal(refused.status, 401);
});

test('a flow cookie past its ten minutes is refused', async () => {
  const expired = await seal(env, FLOW_COOKIE, { state: 's', nonce: 'n', verifier: 'v', returnTo: '/', exp: Math.floor(Date.now() / 1000) - 1 });
  const res = await handleEntraAuth(new Request(`${ORIGIN}/auth/callback?code=x&state=s`, { headers: { Cookie: `${FLOW_COOKIE}=${expired}` } }), env);
  assert.equal(res.status, 401);
});

test('return_to only goes to a path on this site', async () => {
  for (const [given, expected] of [
    ['https%3A%2F%2Fevil.example%2F', '/'],
    ['%2F%2Fevil.example', '/'],
    ['%2F%5Cevil.example', '/'],
    ['%2Fadmin', '/admin'],
  ]) {
    const login = await startLogin(`/auth/login?return_to=${given}`);
    tokenAnswer = { status: 200, body: { id_token: await signToken(idClaims(login.params.get('nonce'))) } };
    const res = await handleEntraAuth(new Request(`${ORIGIN}/auth/callback?code=c&state=${login.params.get('state')}`, {
      headers: { Cookie: `${FLOW_COOKIE}=${login.flow}` },
    }), env);
    assert.equal(res.headers.get('Location'), expected, given);
  }
});

test('the session cookie is refused when missing, tampered with, expired or not TTA', async () => {
  const req = (value) => new Request(`${ORIGIN}/api/me`, { headers: value ? { Cookie: `${SESSION_COOKIE}=${value}` } : {} });
  const now = Math.floor(Date.now() / 1000);
  const person = { id: `${TTA}.x`, tenantId: TTA, objectId: 'x', email: 'staff@thinktechnology.com.au', name: null };
  const good = await seal(env, SESSION_COOKIE, { ...person, exp: now + 60 });
  assert.equal((await entraSession(req(good), env)).objectId, 'x');

  const [iv, data] = good.split('.');
  const flipped = `${iv}.${data.slice(0, -2)}${data.endsWith('A') ? 'B' : 'A'}${data.slice(-1)}`;
  const cases = {
    missing: null,
    tampered: flipped,
    'sealed with another key': await seal({ SESSION_KEY: 'another-session-key-that-is-long-enough-99' }, SESSION_COOKIE, { ...person, exp: now + 60 }),
    'sealed as a flow cookie': await seal(env, FLOW_COOKIE, { ...person, exp: now + 60 }),
    expired: await seal(env, SESSION_COOKIE, { ...person, exp: now - 1 }),
    'another tenant': await seal(env, SESSION_COOKIE, { ...person, tenantId: OTHER_TENANT, exp: now + 60 }),
    'no object ID': await seal(env, SESSION_COOKIE, { ...person, objectId: '', exp: now + 60 }),
  };
  for (const [label, value] of Object.entries(cases)) {
    await assert.rejects(entraSession(req(value), env), { message: /./ }, label);
  }
});

test('logout clears the session and signs out of the TTA tenant', async () => {
  const res = await handleEntraAuth(new Request(`${ORIGIN}/auth/logout`), env);
  assert.equal(res.status, 302);
  const location = new URL(res.headers.get('Location'));
  assert.equal(location.pathname, `/${TTA}/oauth2/v2.0/logout`);
  assert.equal(location.searchParams.get('post_logout_redirect_uri'), `${ORIGIN}/`);
  assert.ok(setCookies(res).some((c) => c.startsWith(`${SESSION_COOKIE}=;`) && c.includes('Max-Age=0')));
});

test('other paths and methods are left to the router', async () => {
  assert.equal(await handleEntraAuth(new Request(`${ORIGIN}/admin`), env), null);
  assert.equal(await handleEntraAuth(new Request(`${ORIGIN}/auth/login`, { method: 'POST' }), env), null);
});

test('verifyEntraIdToken takes the person from tid and oid', async () => {
  const person = await verifyEntraIdToken(await signToken(idClaims('n1')), { clientId: CLIENT_ID, nonce: 'n1' });
  assert.equal(person.id, `${TTA}.00000000-0000-0000-0000-0000000000aa`);
  assert.equal(person.email, 'staff@thinktechnology.com.au');
});

test('a short SESSION_KEY is a configuration error, not a sign-in', async () => {
  await assert.rejects(handleEntraAuth(new Request(`${ORIGIN}/auth/login`), { ...env, SESSION_KEY: 'short' }), /SESSION_KEY/);
});
