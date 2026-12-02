// The member rule: who counts as TTA staff. Both sign-in paths use it, so they can never drift apart.
//   Cloudflare Access: src/access.js reads the claims from the Access token's `custom` object.
//   Entra directly:    src/entra.js reads them from the verified Entra ID token.
//
// A person is staff only when every one of these holds. There is no "when present" mode and no off switch: a
// token without the claims is refused.
//   tid   is TTA's tenant
//   oid   is a non-empty string
//   acct  is 0 (a member, not a guest), as the number 0 or the string "0"
//   idp   is missing, or names TTA's own tenant (anything else is a guest's home organisation)
//   no #EXT# in upn, preferred_username or email (a guest's user name)
//   the address is exactly one mailbox name, one @, then thinktechnology.com.au
// The person is identified by tid and oid, never by email alone.

import { SignInError } from './jwt.js';

// Think Technology Australia's Microsoft Entra tenant. Only its members are staff.
export const TTA_TENANT_ID = 'd87e3b32-9e6d-4bba-9733-6af3397b627e';
export const TTA_ISSUER_V2 = `https://login.microsoftonline.com/${TTA_TENANT_ID}/v2.0`;
export const STAFF_DOMAIN = 'thinktechnology.com.au';

// The issuers Entra names in idp for a TTA member. A guest's idp names their own organisation, live.com or mail.
export const TTA_ISSUERS = new Set([`https://sts.windows.net/${TTA_TENANT_ID}/`, TTA_ISSUER_V2]);

// One mailbox name with no @, space or #, then exactly the TTA domain.
const STAFF_EMAIL = /^[^@\s#]+@thinktechnology\.com\.au$/;

// True for an address that may count as staff: lists of admin emails only count these.
export function isStaffEmail(value) {
  return typeof value === 'string' && STAFF_EMAIL.test(value.trim().toLowerCase());
}

// claims: { email, name, tid, oid, acct, idp, upn, preferredUsername, otherNames }
//   email       the address to check (Access: the token's email; Entra: preferred_username)
//   otherNames  more user names to check for #EXT# (for example the Entra email claim)
// Returns { id, tenantId, objectId, email, name } or throws SignInError.
export function ttaMember(claims) {
  const { email, name, tid, oid, acct, idp, upn, preferredUsername, otherNames = [] } = claims;

  if (tid !== TTA_TENANT_ID) throw new SignInError('Not the TTA tenant.');
  if (typeof oid !== 'string' || !oid.trim()) throw new SignInError('No Entra object ID.');
  if (!(acct === 0 || acct === '0')) throw new SignInError('Guests are not staff.');
  if (idp != null && !TTA_ISSUERS.has(idp)) throw new SignInError('Guests are not staff.');

  for (const userName of [upn, preferredUsername, email, ...otherNames]) {
    if (userName == null) continue;
    if (typeof userName !== 'string') throw new SignInError('Malformed user name.');
    if (userName.toUpperCase().includes('#EXT#')) throw new SignInError('Guests are not staff.');
  }

  if (typeof email !== 'string') throw new SignInError('Not a TTA staff email.');
  const address = email.trim().toLowerCase();
  if (!STAFF_EMAIL.test(address)) throw new SignInError('Not a TTA staff email.');

  return {
    // tid and oid joined with a dot: the stable key for the person. Store this, not the email.
    id: `${tid}.${oid}`,
    tenantId: tid,
    objectId: oid,
    email: address,
    name: typeof name === 'string' && name ? name : null,
  };
}
