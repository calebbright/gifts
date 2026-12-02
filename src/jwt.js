// Shared JWT checks for both sign-in paths: the Cloudflare Access token (src/access.js) and the Entra ID token
// (src/entra.js). RS256 only. No packages: Web Crypto does the signature check.

// Clock skew allowed on nbf.
export const NBF_LEEWAY_SEC = 60;

// Signing keys are cached for an hour. A token with a kid that is not in the
// cache re-reads the keys, at most once every five minutes, so a key rotation
// locks staff out for minutes, not an hour, and a made-up kid cannot make the
// Worker fetch the keys on every request.
const KEY_CACHE_MS = 3600000;
const KEY_REFRESH_MS = 300000;

// Thrown for every refused sign-in. The router turns it into 401.
export class SignInError extends Error {}

export function b64urlToBytes(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const b64 = (s + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function bytesToB64url(bytes) {
  let bin = '';
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Splits and decodes a JWT. A token that is not three base64url parts of JSON objects is refused, never thrown as
// a Worker exception.
export function decodeJwt(token) {
  if (typeof token !== 'string') throw new SignInError('Malformed token.');
  const parts = token.split('.');
  if (parts.length !== 3) throw new SignInError('Malformed token.');
  let header;
  let payload;
  let signature;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
    signature = b64urlToBytes(parts[2]);
  } catch {
    throw new SignInError('Malformed token.');
  }
  if (!isPlainObject(header) || !isPlainObject(payload)) throw new SignInError('Malformed token.');
  return { header, payload, signature, signingInput: `${parts[0]}.${parts[1]}` };
}

// One cache per keys address, so the Access and Entra keys never mix.
const keyCaches = new Map();

async function fetchKeys(url, refresh) {
  const cache = keyCaches.get(url) || { keys: null, fetchedAt: 0 };
  const now = Date.now();
  const age = now - cache.fetchedAt;
  if (cache.keys && (age < KEY_REFRESH_MS || (!refresh && age < KEY_CACHE_MS))) return cache.keys;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Unable to fetch signing keys from ${url}.`);
  const data = await res.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  keyCaches.set(url, { keys, fetchedAt: now });
  return keys;
}

// The signing key for a kid, reading the keys again (rate limited) when the kid is new.
export async function signingKey(url, kid) {
  const find = (keys) => keys.find((k) => isPlainObject(k) && k.kid === kid);
  return find(await fetchKeys(url, false)) || find(await fetchKeys(url, true)) || null;
}

// Verifies a decoded token: RS256 only, signature against keysUrl, exact issuer, audience, expiry and nbf.
// Returns the payload. Everything about who the person is is checked by the caller.
export async function verifyRs256Jwt(decoded, { keysUrl, issuer, audience }) {
  const { header, payload, signature, signingInput } = decoded;
  if (header.alg !== 'RS256') throw new SignInError('Unexpected token algorithm.');

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp < nowSec) throw new SignInError('Token has expired.');
  if (payload.nbf != null && (typeof payload.nbf !== 'number' || payload.nbf > nowSec + NBF_LEEWAY_SEC)) {
    throw new SignInError('Token is not valid yet.');
  }
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audience || !audiences.includes(audience)) throw new SignInError('Token audience mismatch.');
  if (payload.iss !== issuer) throw new SignInError('Token issuer mismatch.');

  if (typeof header.kid !== 'string' || !header.kid) throw new SignInError('Unknown signing key.');
  const jwk = await signingKey(keysUrl, header.kid);
  if (!jwk || jwk.kty !== 'RSA' || typeof jwk.n !== 'string' || typeof jwk.e !== 'string') {
    throw new SignInError('Unknown signing key.');
  }
  // Only the RSA public numbers are imported, so a key's alg, use or x5c fields cannot change how it is used.
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: jwk.n, e: jwk.e },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, new TextEncoder().encode(signingInput));
  if (!valid) throw new SignInError('Invalid token signature.');
  return payload;
}
