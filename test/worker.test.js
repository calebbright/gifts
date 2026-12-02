// Run with: npm test   (node --test, no extra packages)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const TEAM = 'mytta.cloudflareaccess.com';
const AUD = 'test-audience';
const realFetch = globalThis.fetch;
const OTHER_TENANT = '11111111-2222-3333-4444-555555555555';
const memberClaims = { tid: 'd87e3b32-9e6d-4bba-9733-6af3397b627e', oid: '00000000-0000-0000-0000-0000000000aa', acct: 0 };
let keyPair;
const kid = 'test-key';

function b64url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

async function signToken(payload, headerExtra = {}) {
  const header = b64url(Buffer.from(JSON.stringify({ alg: 'RS256', kid, ...headerExtra })));
  const body = b64url(Buffer.from(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, new TextEncoder().encode(`${header}.${body}`));
  return `${header}.${body}.${b64url(new Uint8Array(signature))}`;
}

// A TTA member as Access sends them once the OIDC claims are on the login method: the Entra claims under custom.
function goodPayload(extra = {}) {
  return {
    aud: [AUD],
    iss: `https://${TEAM}`,
    exp: Math.floor(Date.now() / 1000) + 600,
    email: 'staff@thinktechnology.com.au',
    custom: memberClaims,
    ...extra,
  };
}

// Sends a token to /api/me and returns the response.
function me(token) {
  return worker.fetch(new Request('https://app.test/api/me', { headers: { 'Cf-Access-Jwt-Assertion': token } }), env());
}


function env(extra = {}) {
  return {
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: AUD,
    BUILD: '261019.1',
    COMMIT: 'abc1234',
    ASSETS: { fetch: async () => new Response('static file') },
    ...extra,
  };
}

before(async () => {
  keyPair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const jwk = { ...(await crypto.subtle.exportKey('jwk', keyPair.publicKey)), kid };
  globalThis.fetch = async (url) => {
    if (String(url) === `https://${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys: [jwk] });
    throw new Error(`unexpected fetch ${url}`);
  };
});

after(() => {
  globalThis.fetch = realFetch;
});

test('health is public and returns the build and commit', async () => {
  const res = await worker.fetch(new Request('https://app.test/api/health'), env());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, build: '261019.1', commit: 'abc1234' });
});

test('health reports ok false when the database does not answer', async () => {
  const DB = { prepare: () => ({ first: async () => { throw new Error('down'); } }) };
  const res = await worker.fetch(new Request('https://app.test/api/health'), env({ DB }));
  assert.equal((await res.json()).ok, false);
});

test('staff routes refuse a request with no Access token', async () => {
  for (const path of ['/api/me', '/admin', '/admin/settings']) {
    const res = await worker.fetch(new Request(`https://app.test${path}`), env());
    assert.equal(res.status, 401, path);
  }
});

test('staff routes accept a valid Access token', async () => {
  const token = await signToken(goodPayload());
  const res = await worker.fetch(new Request('https://app.test/api/me', { headers: { 'Cf-Access-Jwt-Assertion': token } }), env());
  assert.equal(res.status, 200);
  assert.equal((await res.json()).email, 'staff@thinktechnology.com.au');
});

test('staff routes refuse a token for another audience, an expired token or a bad signature', async () => {
  const wrongAud = await signToken(goodPayload({ aud: ['someone-else'] }));
  const expired = await signToken(goodPayload({ exp: Math.floor(Date.now() / 1000) - 10 }));
  const good = await signToken(goodPayload());
  const tampered = `${good.slice(0, -4)}AAAA`;
  for (const token of [wrongAud, expired, tampered]) {
    const res = await worker.fetch(new Request('https://app.test/api/me', { headers: { 'Cf-Access-Jwt-Assertion': token } }), env());
    assert.equal(res.status, 401);
  }
});

test('staff routes refuse everything when Access is not configured', async () => {
  const token = await signToken(goodPayload());
  const res = await worker.fetch(
    new Request('https://app.test/api/me', { headers: { 'Cf-Access-Jwt-Assertion': token } }),
    env({ ACCESS_AUD: '' }),
  );
  assert.equal(res.status, 401);
});

test('staff routes refuse a token with another issuer, alg HS256, alg none or an nbf an hour ahead', async () => {
  const hour = Math.floor(Date.now() / 1000) + 3600;
  const tokens = [
    await signToken(goodPayload({ iss: 'https://someone-else.cloudflareaccess.com' })),
    await signToken(goodPayload(), { alg: 'HS256' }),
    await signToken(goodPayload(), { alg: 'none' }),
    await signToken(goodPayload({ nbf: hour })),
    await signToken(goodPayload(), { kid: 'unknown-key' }),
  ];
  for (const token of tokens) assert.equal((await me(token)).status, 401);
});

test('a malformed token is refused with 401, not a Worker exception', async () => {
  const nullBody = `${b64url(Buffer.from(JSON.stringify({ alg: 'RS256', kid })))}.${b64url(Buffer.from('null'))}.AAAA`;
  const arrayHeader = `${b64url(Buffer.from('[]'))}.${b64url(Buffer.from('{}'))}.AAAA`;
  for (const token of ['a.b.c', '!!!.###.$$$', nullBody, arrayHeader, 'only-one-part']) {
    assert.equal((await me(token)).status, 401, token);
  }
  const cookie = await worker.fetch(new Request('https://app.test/admin', { headers: { Cookie: 'CF_Authorization=a.b.c' } }), env());
  assert.equal(cookie.status, 401);
});

test('a TTA member with the Entra claims is staff', async () => {
  const res = await me(await signToken(goodPayload({ email: 'Staff@ThinkTechnology.com.au', name: 'Staff Member', custom: memberClaims })));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { email: 'staff@thinktechnology.com.au', name: 'Staff Member' });
});

test('an Access service token is not staff', async () => {
  const serviceToken = { aud: [AUD], iss: `https://${TEAM}`, exp: Math.floor(Date.now() / 1000) + 600, sub: '', common_name: 'abc.access' };
  assert.equal((await me(await signToken(serviceToken))).status, 401);
  // Even one that somehow also carries a staff email.
  assert.equal((await me(await signToken({ ...serviceToken, email: 'staff@thinktechnology.com.au' }))).status, 401);
});

test('a token with no email is not staff', async () => {
  const { email, ...noEmail } = goodPayload({ sub: 'staff@thinktechnology.com.au' });
  assert.ok(email);
  assert.equal((await me(await signToken(noEmail))).status, 401);
});

test('an email outside thinktechnology.com.au is not staff', async () => {
  const emails = [
    'person@othercorp.example',
    'staff@thinktechnology.com.au.othercorp.example',
    'staff@sub.thinktechnology.com.au',
    'person_othercorp.example#EXT#@thinktechnology.com.au',
    'two@at@thinktechnology.com.au',
    '@thinktechnology.com.au',
  ];
  for (const address of emails) {
    const res = await me(await signToken(goodPayload({ email: address, custom: memberClaims })));
    assert.equal(res.status, 401, address);
  }
});

test('a guest or another tenant is refused', async () => {
  const cases = [
    { ...memberClaims, acct: 1 },
    { ...memberClaims, acct: '1' },
    { ...memberClaims, acct: true },
    { ...memberClaims, idp: `https://sts.windows.net/${OTHER_TENANT}/` },
    { ...memberClaims, idp: 'live.com' },
    { ...memberClaims, idp: 'mail' },
    { ...memberClaims, tid: OTHER_TENANT },
    { ...memberClaims, oid: '' },
    { ...memberClaims, oid: 42 },
    { ...memberClaims, upn: 'person_othercorp.example#EXT#@thinktechnology.onmicrosoft.com' },
    { ...memberClaims, preferred_username: 'person_othercorp.example#ext#@thinktechnology.com.au' },
  ];
  for (const custom of cases) {
    const res = await me(await signToken(goodPayload({ custom })));
    assert.equal(res.status, 401, JSON.stringify(custom));
  }
  // A member whose idp names TTA itself is still staff, as is acct as the string "0".
  for (const custom of [
    { ...memberClaims, idp: 'https://sts.windows.net/d87e3b32-9e6d-4bba-9733-6af3397b627e/' },
    { ...memberClaims, idp: 'https://login.microsoftonline.com/d87e3b32-9e6d-4bba-9733-6af3397b627e/v2.0' },
    { ...memberClaims, acct: '0', upn: 'staff@thinktechnology.com.au' },
  ]) {
    assert.equal((await me(await signToken(goodPayload({ custom })))).status, 200, JSON.stringify(custom));
  }
});

test('a TTA email without the Entra claims is refused: the claims are required, not checked when present', async () => {
  const { tid, oid, acct } = memberClaims;
  const cases = [
    undefined,
    null,
    'not-an-object',
    [],
    {},
    { oid, acct },
    { tid, acct },
    { tid, oid },
    { tid, oid, acct: null },
  ];
  for (const custom of cases) {
    const res = await me(await signToken(goodPayload({ custom })));
    assert.equal(res.status, 401, JSON.stringify(custom));
  }
});

test('the direct Entra sign-in is not wired in by default', async () => {
  for (const path of ['/auth/login', '/auth/callback?code=x&state=y', '/auth/logout']) {
    const res = await worker.fetch(new Request(`https://app.test${path}`), env());
    assert.equal(await res.text(), 'static file', path);
  }
});

test('public pages are served from the static assets', async () => {
  const res = await worker.fetch(new Request('https://app.test/'), env());
  assert.equal(await res.text(), 'static file');
});
