# Configuration

The single source of truth for this app's configuration. If reality and this
file disagree, fix this file in the same pull request.

## Worker vars (`wrangler.jsonc`, in git, no secrets)

| Name | What it is |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | `mytta.cloudflareaccess.com` |
| `ACCESS_AUD` | The Access application's Audience (AUD) tag. |
| `BUILD` | The build number `YYMMDD.N`. Set by the Deploy workflow; `dev` in git. |
| `COMMIT` | The short commit. Set by the Deploy workflow. |
| `ENTRA_CLIENT_ID` | Only for direct Entra sign-in ([SETUP.md](SETUP.md) section 7): the app registration's Application (client) ID. Not set in the template. |

## Worker secrets (`wrangler secret put`, never in git)

| Name | What it is |
| --- | --- |
| `SETTINGS_KEY` | Encrypts API keys saved in the admin page (AES-GCM). Backed up in IT Glue. |
| `ENTRA_CLIENT_SECRET` | Only for direct Entra sign-in: the app registration's client secret. Backed up in IT Glue. |
| `SESSION_KEY` | Only for direct Entra sign-in: at least 32 random characters that seal the sign-in and session cookies. Backed up in IT Glue. |

## Bindings

| Binding | Resource |
| --- | --- |
| `ASSETS` | Static files from `public/`. |
| `DB` | D1 database `<app>` (`<database_id>`). Not bound yet. |
| `FILES` | R2 bucket `<app>-files`. Not bound yet. |

## GitHub secrets and variables

| Name | Kind | What it is |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | Secret | Deploy token (see `docs/SETUP.md` step 1). |
| `CLOUDFLARE_ACCOUNT_ID` | Secret | `69c2a89e81c224a090be4fe5879924d0` |
| `DEPLOY_ENABLED` | Variable | `true` turns the Deploy workflow on. |
| `D1_DATABASE` | Variable | `DB`. When set, the Deploy workflow applies D1 migrations. |
| `APP_HOST` | Variable | The public address. When set, the Deploy workflow checks the live build. |

## D1 schema

| Table | Columns |
| --- | --- |
| `settings` | `key` (primary key), `value`, `encrypted`, `updated_by`, `updated_at` |
| `audit_log` | `id`, `at`, `email`, `action`, `detail` |

## Integrations

<List each external service: what it is used for, where its key is saved, and whether it is read-only.>

## Auth

Only members of TTA's Microsoft Entra tenant
(`d87e3b32-9e6d-4bba-9733-6af3397b627e`) can sign in. Guests, other
tenants, personal Microsoft accounts and Access service tokens are refused.
This is required, with no off switch: a token without the Entra claims is
refused.

### The member rule

[src/member.js](../src/member.js) (`ttaMember()`) is the one copy of the
rule. Both sign-in paths call it. A person is let in only when all of these
hold:

1. The token is verified first: RS256 only, signature, exact issuer,
   audience, expiry, and `nbf` with 60 seconds of skew
   ([src/jwt.js](../src/jwt.js)).
2. `tid` is `d87e3b32-9e6d-4bba-9733-6af3397b627e`.
3. `oid` is a non-empty string.
4. `acct` is present and is `0` (the number or the string). `1` is a guest.
5. `idp`, if present, is `https://sts.windows.net/d87e3b32-9e6d-4bba-9733-6af3397b627e/`
   or `https://login.microsoftonline.com/d87e3b32-9e6d-4bba-9733-6af3397b627e/v2.0`.
   Any other value (another tenant, `live.com`, `mail`) is a guest.
6. No `#EXT#` in `upn`, `preferred_username` or the email.
7. The email is exactly one mailbox name, one `@`, then `thinktechnology.com.au`.
8. On the Access path, the token is not an Access service token
   (`common_name`, or no email).

The person is identified by `tid` and `oid` (`id` is `<tid>.<oid>`), never by
email alone. Any list of admin emails only counts `@thinktechnology.com.au`
addresses (`isStaffEmail()`), and the first person to sign in is never made
an admin.

### Cloudflare Access (the default)

Cloudflare Access with Microsoft 365 (Entra ID) through the **Login with
Microsoft Account** login method (`70539966-3a1e-4f10-b93c-a65dca22e20e`,
Entra app **Cloudflare SSO**, client ID
`30ce0fc5-55d2-4388-9bd4-5f590f584320`), on `/admin` and `/api`.

- The Access application accepts only that login method, with Instant Auth.
- Its one policy, `TTA members (Microsoft)`, includes **Emails ending in**
  `@thinktechnology.com.au` and requires the login method, **OIDC Claim**
  `acct` = `0` and **OIDC Claim** `tid` = TTA's tenant. No Service Auth rule.
  Never attach the reusable policy **TTA MCP - Any TTA account**: guests
  pass it.
- [scripts/setup-access.mjs](../scripts/setup-access.mjs)
  (`npm run setup:access`) creates or updates both. It stops before changing
  anything if the login method does not pass the claims `tid`, `oid`,
  `acct` and `idp`.
- The login method must pass the OIDC claims `tid`, `oid`, `acct`, `idp` and
  `upn` ([SETUP.md](SETUP.md), "Before you start"). Access puts them in its
  token under `custom`, which is where `staffIdentity()` in
  [src/access.js](../src/access.js) reads them. Until they are there, every
  sign-in is refused.

`verifyAccessJwt()` checks the token against
`https://mytta.cloudflareaccess.com/cdn-cgi/access/certs`, audience
`ACCESS_AUD` and issuer `https://mytta.cloudflareaccess.com`, then calls
`staffIdentity()`. It refuses everything when `ACCESS_AUD` is empty.

### Entra directly (reference, off by default)

[src/entra.js](../src/entra.js) is for an app with no Access in front. It is
not wired into the router. [SETUP.md](SETUP.md) section 7 has the Entra app
registration and the steps to switch.

- Authority pinned to `https://login.microsoftonline.com/d87e3b32-9e6d-4bba-9733-6af3397b627e`, never `common` or `organizations`.
- Authorisation code flow with PKCE (S256). `state`, `nonce` and the code
  verifier sit in the sealed cookie `__Host-entra-flow` (AES-GCM, HttpOnly,
  Secure, SameSite=Lax, ten minutes). The code is redeemed on the server
  with `ENTRA_CLIENT_SECRET`.
- The ID token is checked against
  `https://login.microsoftonline.com/d87e3b32-9e6d-4bba-9733-6af3397b627e/discovery/v2.0/keys`:
  RS256 only, `aud` = `ENTRA_CLIENT_ID`, issuer exactly
  `https://login.microsoftonline.com/d87e3b32-9e6d-4bba-9733-6af3397b627e/v2.0`,
  `nonce`, expiry and `nbf`. Then the member rule, with `preferred_username`
  as the email.
- The session is the sealed cookie `__Host-session` (AES-GCM, HttpOnly,
  Secure, SameSite=Lax, one hour). Each cookie has its own key, derived from
  `SESSION_KEY`.
- The Entra app registration is single tenant, has the optional ID claims
  `acct` and `upn`, **Assignment required** = **Yes** with a staff group, and
  is in the Conditional Access policy **Block guests from TTA staff apps**.

A refused request gets 401 `Sign in required.` and a warning in the Worker
logs. `/api/health` and public pages are open.

## Hosting

- Cloudflare account `69c2a89e81c224a090be4fe5879924d0`.
- Worker `<app>` on the custom domain `<host>`.
- Logs: Workers observability, in the Worker's **Logs** tab.
