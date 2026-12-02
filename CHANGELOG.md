# Changelog

All notable changes are recorded here, newest first. Every PR adds a section
headed with its build number (`YYMMDD.N`, where N is the PR number), returned
by `/api/health`. Merges deploy automatically, so a section is live about two
minutes after its PR merges.

Format per entry: what changed, why, and any operator action needed.

## Build 261118.5 (PR 5)

### Changed
- **New rule in `CLAUDE.md`: spell out every action, with no assumed
  knowledge.** Caleb's rule, 18 November 2026. Every set of steps, in chat
  and in every file, starts at opening a terminal (or the browser) and
  covers getting the repo, checking the tools, the command itself in its own
  code block, and what you see when it worked or did not. Added to
  **Instructions for people** and the **House rules log**.
- [CONTRIBUTING.md](CONTRIBUTING.md) has a new section,
  [Set up your computer (once)](CONTRIBUTING.md#set-up-your-computer-once):
  Homebrew, git, `gh` and Node.js on a Mac, the same through `winget` on
  Windows, `gh auth login` step by step, a tool check, and telling git who
  you are. **Get the repo and run it on your computer** and **Make a
  change** are spelled out step by step.
- [README.md](README.md): **Start a new repo from this template** is now 32
  browser steps, including editing files on GitHub and the branch ruleset.
  **Local development** links to the full steps in CONTRIBUTING.md.
- [docs/SETUP.md](docs/SETUP.md): every section is rewritten to the rule.
  Terminal steps start at opening a terminal and getting the repo, sign in
  with `npx wrangler login`, set the account with `CLOUDFLARE_ACCOUNT_ID`,
  and give Mac and Windows commands where they differ. Keys are made with a
  `node` command instead of `openssl`, so the steps work on Windows too, and
  are saved in IT Glue before they are uploaded. File edits are done on
  GitHub through a pull request. The Access script is run as
  `node scripts/setup-access.mjs`, which works the same in the Mac terminal
  and Windows PowerShell.
- [scripts/setup-access.mjs](scripts/setup-access.mjs): its usage notes and
  every message that tells you what to do next (claims missing, no token,
  template name and host, duplicate application, other policies, the AUD
  tag) now give numbered steps. What it does is unchanged.
- [.dev.vars.example](.dev.vars.example): the key notes use the `node`
  command and point to the full steps.
- Operator action: none.

## Build 261114.4 (PR 4)

### Security
- **Only TTA tenant members can sign in, always.** Caleb's rule, 14 November
  2026. The Entra claims are now required, not checked when present. A token
  is refused unless `tid` is TTA's tenant, `oid` is set, `acct` is `0`, any
  `idp` is TTA's own, no user name has `#EXT#`, and the email is exactly
  `<name>@thinktechnology.com.au`. A token with no claims is refused. There
  is no off switch. Closes SEC-1 in
  [docs/PLANNED-SECURITY-UPDATES.md](docs/PLANNED-SECURITY-UPDATES.md).
- The rule lives once, in [src/member.js](src/member.js), and both sign-in
  paths use it. The JWT checks both paths share (RS256 only, signature,
  issuer, audience, expiry, `nbf`, key cache) moved to
  [src/jwt.js](src/jwt.js). The person is identified by `tid` and `oid`
  (`id` is `<tid>.<oid>`), never by email alone. `AccessError` is still
  exported from `src/access.js`.
- **Direct Entra sign-in reference, off by default.** [src/entra.js](src/entra.js)
  is for an app with no Access in front: TTA tenant authority only,
  authorisation code flow with PKCE, sealed `state`/`nonce` cookie, ID token
  checked against the tenant's keys, then the member rule, and a sealed
  one-hour session cookie. It is not wired into the router.
  [docs/SETUP.md](docs/SETUP.md) section 7 has the Entra app registration
  (single tenant, optional claims, assignment required, the guest block
  policy) and the steps to switch.
- **Access setup script.** [scripts/setup-access.mjs](scripts/setup-access.mjs)
  (`npm run setup:access`) creates or updates the app's Access application
  (only **Login with Microsoft Account**, Instant Auth) and its one policy
  (emails ending `@thinktechnology.com.au`; require that login method, OIDC
  claim `acct` = `0` and `tid` = TTA). It reads the login method first and
  stops if it does not pass `tid`, `oid`, `acct` and `idp`. Safe to re-run.
- Tests: required claims on the Access path, the member rule, the whole
  direct Entra flow (member allowed; guests, other tenants, missing claims,
  wrong `aud` or `iss`, expired, HS256 and none, nonce mismatch, bad state,
  forged cookies refused) and the setup script against a stubbed API
  ([test/](test/)).
- Operator action, once for the TTA account: add the optional claims `acct`
  and `upn` to the **Cloudflare SSO** Entra app, then the OIDC claims `tid`,
  `oid`, `acct`, `idp` and `upn` to the **Login with Microsoft Account**
  login method ([docs/SETUP.md](docs/SETUP.md), "Before you start"). As of
  14 November 2026 they are not there, so an app built from the template
  refuses everyone until they are. This repo does not deploy, so nothing
  live changes.
- An app made from the template takes the new `src/jwt.js`, `src/member.js`
  and `src/access.js` only after those claims are live, or every staff
  sign-in is refused.

## Build 261114.3 (PR 3)

### Security
- **The Worker now checks that the person is TTA staff, not just that the
  Access token is real.** Sign-in audit, finding 1 (Medium). New
  `staffIdentity()` in [src/access.js](src/access.js). After the signature,
  audience, issuer and expiry checks it refuses an Access service token
  (`common_name`), a token with no email, and any email that is not exactly
  `<name>@thinktechnology.com.au` (so a guest `#EXT#` name or another
  domain gets 401). When the Entra claims `tid`, `acct`, `idp` and `oid` are
  in the token (under `custom`), a wrong tenant or a guest is refused too.
  They are not required yet: see
  [docs/PLANNED-SECURITY-UPDATES.md](docs/PLANNED-SECURITY-UPDATES.md) SEC-1.
- **A malformed token now gets 401, not a Worker exception (500).** Audit
  finding 2 (Low). Bad base64url or JSON, and a header or body that is not a
  JSON object, are refused as a malformed token.
- **Signing key rotation and explicit algorithm checks.** Audit finding 3
  (Low). A token with a key ID that is not in the cache reads the Access
  signing keys again, at most once every five minutes, so a key rotation no
  longer refuses staff for up to an hour. A header `alg` other than `RS256`
  and an `nbf` more than 60 seconds ahead are refused.
- Tests: guest, other tenant, other email domain, service token, no email,
  malformed tokens, `alg` HS256 and none, `nbf`, unknown key and key
  rotation ([test/worker.test.js](test/worker.test.js),
  [test/signing-keys.test.js](test/signing-keys.test.js)).
- Operator action: none for this repo (it does not deploy). Every app made
  from the template should take the same change to `src/access.js`. Its
  Access policy must only admit `@thinktechnology.com.au` addresses, which
  the documented policy already does. An app whose policy admits a service
  token or another domain on purpose must handle that before it takes this
  change.

## Build 261103.2 (PR 2)

### Changed
- **New rule in `CLAUDE.md`: detailed steps and links.** Caleb's rule, 3
  November 2026. Steps for a person are always detailed and numbered, in
  chat as well as in scripts and docs. Every file mentioned is a link to the
  file, and every page mentioned is a link to the page. Added to
  **Instructions for people** and the **House rules log**.
- Operator action: none.

## Template 261019 (PR 1)

### Added
- **Standard Cloudflare Workers template.** `CLAUDE.md` with the standing
  rules (pull first, PR, merge, deploy, build number, docs, registers,
  security, writing, design), a small Worker with a public `/api/health` and
  Access-checked staff routes, tests, the first D1 migration,
  `build-number.sh`, sharded CI, the Deploy workflow (tests, migrations,
  deploy with the build number, live build check), and the docs every repo
  keeps.
- Operator action for a new app: follow the steps in `README.md`, then
  `docs/SETUP.md`.
