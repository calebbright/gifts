// Direct Microsoft Entra ID sign-in: a reference for an app with no Cloudflare Access in front of it.
//
// NOT WIRED IN. The template signs people in with Cloudflare Access (src/access.js). To switch an app to this
// module, follow docs/SETUP.md "Sign in to Entra directly (no Access)". Nothing here runs until src/index.js
// routes to it.
//
// Routes it serves (handleEntraAuth):
//   GET /auth/login?return_to=/admin   start the sign-in at TTA's tenant
//   GET /auth/callback                 Entra sends the person back here with a code
//   GET /auth/logout                   end the session, then sign out of Entra
// And for every staff request: entraSession(request, env) returns the person or throws SignInError.
//
// How it keeps to the member rule:
//   - The authority is TTA's tenant, never common or organizations, so another tenant cannot even start.
//   - Authorisation code flow with PKCE (S256). state, nonce and the code verifier live in a sealed,
//     HttpOnly, Secure, SameSite=Lax cookie for ten minutes. The code is redeemed here, on the server.
//   - The ID token is verified against the tenant's own keys: RS256 only, aud = ENTRA_CLIENT_ID, the exact v2
//     issuer, nonce, expiry and nbf. Then ttaMember() (src/member.js) refuses guests, other tenants and missing
//     claims.
//   - The session is a sealed (AES-GCM) cookie that lasts one hour, HttpOnly, Secure, SameSite=Lax.
//
// Settings:
//   ENTRA_CLIENT_ID      var     the app registration's Application (client) ID
//   ENTRA_CLIENT_SECRET  secret  a client secret of that registration
//   SESSION_KEY          secret  at least 32 random characters; seals the cookies (openssl rand -base64 32)

import { SignInError, bytesToB64url, b64urlToBytes, decodeJwt, isPlainObject, verifyRs256Jwt } from './jwt.js';
import { ttaMember, TTA_TENANT_ID, TTA_ISSUER_V2 } from './member.js';

const AUTHORITY = `https://login.microsoftonline.com/${TTA_TENANT_ID}`;
export const ENTRA_AUTHORIZE_URL = `${AUTHORITY}/oauth2/v2.0/authorize`;
export const ENTRA_TOKEN_URL = `${AUTHORITY}/oauth2/v2.0/token`;
export const ENTRA_LOGOUT_URL = `${AUTHORITY}/oauth2/v2.0/logout`;
export const ENTRA_KEYS_URL = `${AUTHORITY}/discovery/v2.0/keys`;

// __Host- cookies must be Secure, Path=/ and have no Domain, so no other host can set or read them.
export const FLOW_COOKIE = '__Host-entra-flow';
export const SESSION_COOKIE = '__Host-session';
const FLOW_TTL_SEC = 600;
export const SESSION_TTL_SEC = 3600;

const CALLBACK_PATH = '/auth/callback';

// Serves /auth/login, /auth/callback and /auth/logout. Returns null for any other path.
export async function handleEntraAuth(request, env) {
  const url = new URL(request.url);
  if (request.method !== 'GET') return null;
  try {
    if (url.pathname === '/auth/login') return await entraLogin(request, env);
    if (url.pathname === CALLBACK_PATH) return await entraCallback(request, env);
    if (url.pathname === '/auth/logout') return entraLogout(request);
  } catch (err) {
    if (err instanceof SignInError) {
      console.warn(`Entra sign-in refused at ${url.pathname}: ${err.message}`);
      return new Response('Sign in refused. Only Think Technology Australia staff can use this app.', {
        status: 401,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Set-Cookie': clearCookie(FLOW_COOKIE) },
      });
    }
    throw err;
  }
  return null;
}

export async function entraLogin(request, env) {
  const clientId = requireSetting(env, 'ENTRA_CLIENT_ID');
  const url = new URL(request.url);
  const state = randomToken();
  const nonce = randomToken();
  const verifier = randomToken();
  const challenge = bytesToB64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const flow = { state, nonce, verifier, returnTo: safeReturnTo(url.searchParams.get('return_to')), exp: nowSec() + FLOW_TTL_SEC };

  const authorize = new URL(ENTRA_AUTHORIZE_URL);
  authorize.search = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: `${url.origin}${CALLBACK_PATH}`,
    // query, not form_post: a SameSite=Lax cookie is not sent on a cross-site POST.
    response_mode: 'query',
    scope: 'openid profile email',
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();

  return redirect(authorize.toString(), [
    cookie(FLOW_COOKIE, await seal(env, FLOW_COOKIE, flow), FLOW_TTL_SEC),
  ]);
}

export async function entraCallback(request, env) {
  const clientId = requireSetting(env, 'ENTRA_CLIENT_ID');
  const clientSecret = requireSetting(env, 'ENTRA_CLIENT_SECRET');
  const url = new URL(request.url);

  const flow = await unseal(env, FLOW_COOKIE, getCookie(request, FLOW_COOKIE));
  if (!flow || typeof flow.state !== 'string' || typeof flow.nonce !== 'string' || typeof flow.verifier !== 'string') {
    throw new SignInError('Sign-in expired or was not started here.');
  }
  const state = url.searchParams.get('state');
  if (!state || !sameString(state, flow.state)) throw new SignInError('Sign-in state mismatch.');
  if (url.searchParams.get('error')) throw new SignInError(`Entra refused the sign-in: ${url.searchParams.get('error')}.`);
  const code = url.searchParams.get('code');
  if (!code) throw new SignInError('No authorisation code.');

  const res = await fetch(ENTRA_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: `${url.origin}${CALLBACK_PATH}`,
      code_verifier: flow.verifier,
    }),
  });
  const tokens = await res.json().catch(() => null);
  if (!res.ok || !isPlainObject(tokens) || typeof tokens.id_token !== 'string') {
    throw new SignInError('Entra did not return an ID token.');
  }

  const person = await verifyEntraIdToken(tokens.id_token, { clientId, nonce: flow.nonce });
  const session = { ...person, exp: nowSec() + SESSION_TTL_SEC };
  return redirect(flow.returnTo || '/', [
    clearCookie(FLOW_COOKIE),
    cookie(SESSION_COOKIE, await seal(env, SESSION_COOKIE, session), SESSION_TTL_SEC),
  ]);
}

// Verifies an Entra ID token from TTA's tenant and applies the member rule. Returns the person.
export async function verifyEntraIdToken(idToken, { clientId, nonce }) {
  const claims = await verifyRs256Jwt(decodeJwt(idToken), {
    keysUrl: ENTRA_KEYS_URL,
    issuer: TTA_ISSUER_V2,
    audience: clientId,
  });
  if (typeof claims.nonce !== 'string' || !sameString(claims.nonce, nonce)) throw new SignInError('Nonce mismatch.');
  return ttaMember({
    // preferred_username is the person's sign-in name. The email claim, when present, is checked for #EXT# too.
    email: claims.preferred_username ?? claims.email,
    name: claims.name,
    tid: claims.tid,
    oid: claims.oid,
    acct: claims.acct,
    idp: claims.idp,
    upn: claims.upn,
    preferredUsername: claims.preferred_username,
    otherNames: [claims.email],
  });
}

// The signed-in person for a staff request, or SignInError. Use it where src/index.js calls verifyAccessJwt().
export async function entraSession(request, env) {
  const session = await unseal(env, SESSION_COOKIE, getCookie(request, SESSION_COOKIE));
  if (!session) throw new SignInError('Sign in required.');
  if (typeof session.exp !== 'number' || session.exp < nowSec()) throw new SignInError('Session has expired.');
  if (session.tenantId !== TTA_TENANT_ID || typeof session.objectId !== 'string' || !session.objectId) {
    throw new SignInError('Not a TTA session.');
  }
  return { id: session.id, tenantId: session.tenantId, objectId: session.objectId, email: session.email, name: session.name };
}

export function entraLogout(request) {
  const url = new URL(request.url);
  const logout = new URL(ENTRA_LOGOUT_URL);
  logout.searchParams.set('post_logout_redirect_uri', `${url.origin}/`);
  return redirect(logout.toString(), [clearCookie(SESSION_COOKIE), clearCookie(FLOW_COOKIE)]);
}

// Where a staff page sends a person with no session, for example: return Response.redirect(loginUrl(request), 302).
export function loginUrl(request) {
  const url = new URL(request.url);
  return `${url.origin}/auth/login?return_to=${encodeURIComponent(url.pathname + url.search)}`;
}

// ---- helpers ----

function requireSetting(env, name) {
  const value = env[name];
  if (typeof value !== 'string' || !value) throw new Error(`${name} is not set on the worker.`);
  return value;
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function randomToken() {
  return bytesToB64url(crypto.getRandomValues(new Uint8Array(32)));
}

// Only a path on this site: one leading slash, no // or /\ (another host), nothing else.
function safeReturnTo(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  return value;
}

function sameString(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// One AES-GCM key per cookie name, derived from SESSION_KEY with HKDF, so a flow cookie can never pass as a session.
async function cookieKey(env, purpose) {
  const secret = env.SESSION_KEY;
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('SESSION_KEY must be at least 32 characters.');
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode(`tta-cookie:${purpose}`) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function seal(env, purpose, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(value));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cookieKey(env, purpose), data);
  return `${bytesToB64url(iv)}.${bytesToB64url(sealed)}`;
}

// The cookie's value, or null when it is missing, tampered with, sealed for another purpose, or past its exp.
export async function unseal(env, purpose, sealed) {
  if (typeof sealed !== 'string') return null;
  const [ivPart, dataPart, extra] = sealed.split('.');
  if (!ivPart || !dataPart || extra !== undefined) return null;
  let value;
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64urlToBytes(ivPart) }, await cookieKey(env, purpose), b64urlToBytes(dataPart));
    value = JSON.parse(new TextDecoder().decode(plain));
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('SESSION_KEY')) throw err;
    return null;
  }
  if (!isPlainObject(value) || typeof value.exp !== 'number' || value.exp < nowSec()) return null;
  return value;
}

function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

function clearCookie(name) {
  return `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

function getCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

function redirect(location, cookies) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
}
