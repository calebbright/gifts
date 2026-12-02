// Run with: npm test   (node --test, no extra packages)
// Signing key cache and key rotation. Its own file, so the key cache starts empty.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const TEAM = 'mytta.cloudflareaccess.com';
const AUD = 'test-audience';
const CERTS = `https://${TEAM}/cdn-cgi/access/certs`;
const realFetch = globalThis.fetch;
const keys = {};
let certAnswers = [];
let certFetches = 0;

function b64url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

async function makeKey(kid) {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  return { kid, pair, jwk: { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid } };
}

async function signToken(key) {
  const header = b64url(Buffer.from(JSON.stringify({ alg: 'RS256', kid: key.kid })));
  const body = b64url(Buffer.from(JSON.stringify({
    aud: [AUD],
    iss: `https://${TEAM}`,
    exp: Math.floor(Date.now() / 1000) + 3600,
    email: 'staff@thinktechnology.com.au',
    custom: { tid: 'd87e3b32-9e6d-4bba-9733-6af3397b627e', oid: '00000000-0000-0000-0000-0000000000aa', acct: 0 },
  })));
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.pair.privateKey, new TextEncoder().encode(`${header}.${body}`));
  return `${header}.${body}.${b64url(new Uint8Array(signature))}`;
}

async function me(token) {
  const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ASSETS: { fetch: async () => new Response('static file') } };
  return worker.fetch(new Request('https://app.test/api/me', { headers: { 'Cf-Access-Jwt-Assertion': token } }), env);
}

before(async () => {
  keys.a = await makeKey('key-a');
  keys.b = await makeKey('key-b');
  globalThis.fetch = async (url) => {
    if (String(url) !== CERTS) throw new Error(`unexpected fetch ${url}`);
    certFetches += 1;
    // Each fetch takes the next answer; the last one repeats.
    const answer = certAnswers.length > 1 ? certAnswers.shift() : certAnswers[0];
    return Response.json({ keys: answer.map((k) => k.jwk) });
  };
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
});

after(() => {
  mock.timers.reset();
  globalThis.fetch = realFetch;
});

test('the signing keys are cached and a made-up kid does not fetch them again', async () => {
  certAnswers = [[keys.a]];
  assert.equal((await me(await signToken(keys.a))).status, 200);
  assert.equal(certFetches, 1);
  assert.equal((await me(await signToken({ ...keys.a, kid: 'made-up' }))).status, 401);
  assert.equal((await me(await signToken(keys.a))).status, 200);
  assert.equal(certFetches, 1);
});

test('after a key rotation a token signed with the new key is accepted without waiting an hour', async () => {
  // The cached keys only hold key A. Cloudflare now signs with key B.
  certAnswers = [[keys.a, keys.b]];
  const rotated = await signToken(keys.b);

  // Within five minutes of the last fetch the keys are not read again.
  assert.equal((await me(rotated)).status, 401);
  assert.equal(certFetches, 1);

  // Six minutes on, the unknown kid reads the keys again once, and key B is found.
  mock.timers.tick(6 * 60 * 1000);
  assert.equal((await me(rotated)).status, 200);
  assert.equal(certFetches, 2);

  // The current key still works, from the cache.
  assert.equal((await me(await signToken(keys.a))).status, 200);
  assert.equal(certFetches, 2);
});

test('the keys are read again once the hour is up', async () => {
  mock.timers.tick(61 * 60 * 1000);
  assert.equal((await me(await signToken(keys.b))).status, 200);
  assert.equal(certFetches, 3);
});
