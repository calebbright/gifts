// Cloudflare Access JWT validation for the staff-only routes. The template's default sign-in path.
//
// Cloudflare Access (with Microsoft Entra ID / Microsoft 365 as the identity
// provider) authenticates staff at the edge before requests reach this
// worker, and attaches a signed JWT in the Cf-Access-Jwt-Assertion header.
// This module verifies that JWT so the API cannot be reached if Access is
// misconfigured or bypassed, then applies the member rule (src/member.js),
// so a loose Access policy alone never makes someone staff.
//
// The member rule needs the Entra claims tid, oid, acct, idp and upn in the
// token. Access puts them under `custom` once they are added as OIDC claims on
// the "Login with Microsoft Account" login method (docs/SETUP.md, before you
// start). Without them every sign-in is refused. That is on purpose.

import { SignInError, decodeJwt, isPlainObject, verifyRs256Jwt } from './jwt.js';
import { ttaMember, TTA_TENANT_ID } from './member.js';

export { TTA_TENANT_ID };
// Kept under its old name for apps that import it from here.
export { SignInError as AccessError };

export async function verifyAccessJwt(request, env) {
  const teamDomain = env.ACCESS_TEAM_DOMAIN;
  const aud = env.ACCESS_AUD;
  if (!teamDomain || !aud) {
    throw new SignInError('Access validation is not configured on the worker.');
  }

  const token = request.headers.get('Cf-Access-Jwt-Assertion')
    || getCookie(request, 'CF_Authorization');
  if (!token) throw new SignInError('Missing Cloudflare Access token.');

  const payload = await verifyRs256Jwt(decodeJwt(token), {
    keysUrl: `https://${teamDomain}/cdn-cgi/access/certs`,
    issuer: `https://${teamDomain}`,
    audience: aud,
  });
  return staffIdentity(payload);
}

// Who a verified Access token belongs to, or SignInError when it is not a TTA member.
// Call it only on a payload whose signature, audience, issuer and expiry are checked.
//
// Refused: an Access service token (common_name, or no email), and anyone the
// member rule refuses: a missing or wrong tid, a missing oid, a missing acct or
// one other than 0, a foreign idp, #EXT# in a user name, or an email that is
// not exactly <name>@thinktechnology.com.au.
export function staffIdentity(payload) {
  if (!isPlainObject(payload) || payload.common_name != null || typeof payload.email !== 'string') {
    throw new SignInError('Not a staff sign-in.');
  }
  const custom = isPlainObject(payload.custom) ? payload.custom : {};
  return ttaMember({
    email: payload.email,
    name: payload.name,
    tid: custom.tid,
    oid: custom.oid,
    acct: custom.acct,
    idp: custom.idp,
    upn: custom.upn,
    preferredUsername: custom.preferred_username,
  });
}

function getCookie(request, name) {
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? match[1] : null;
}
