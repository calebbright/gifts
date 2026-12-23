# Changelog

All notable changes are recorded here, newest first. Every PR adds a section
headed with its build number (`YYMMDD.N`, where N is the PR number), returned
by `/api/health`. Merges deploy automatically, so a section is live about two
minutes after its PR merges.

Format per entry: what changed, why, and any operator action needed.

## Build 261223.4 (PR 4)

### Changed
- The present list shows a 💌 icon on a present that has a message, instead
  of the message text. This keeps the list short and stops messages being
  read before the present is opened. Tap the present to read the message.
  The removed presents under **Menu > Admin** show the same icon. Search
  still looks inside messages, and the **Open** screen has not changed.

### Operator actions
- None.

## Build 261203.3 (PR 3)

### Changed
- The Deploy workflow checks the Cloudflare token first, with the new
  [scripts/check-cloudflare-token.sh](scripts/check-cloudflare-token.sh).
  It tests the token, Workers in the Bright Co account, and the `gift-list`
  D1 database one at a time. If one fails, it lists the accounts the token
  can reach and the steps to fix it. Before this, a missing permission only
  showed as code `7403` in the migration step.
- The Deploy workflow no longer reads the `CLOUDFLARE_ACCOUNT_ID` secret.
  The account ID comes from `account_id` in [wrangler.jsonc](wrangler.jsonc),
  which wrangler already used first.
- [docs/SETUP.md](docs/SETUP.md) section 1 warns that the **Edit Cloudflare
  Workers** template has no D1 permission, so the **D1 Edit** row must be
  added.

### Operator actions
- If the token check fails, follow the steps it prints. They are also in
  [docs/SETUP.md](docs/SETUP.md) section 1a.

## Build 261203.2 (PR 2)

### Changed
- The CI and Deploy workflows use `actions/checkout@v5` and
  `actions/setup-node@v5`. These run on Node.js 24, so GitHub no longer warns
  that Node.js 20 is deprecated. The app does not change.

### Operator actions
- None.

## Build 261203.1 (PR 1)

### Changed
- **The repo is now the present list.** The TTA Cloudflare template is
  replaced by the app that runs at <https://gifts.brightco.au>: numbered
  presents with For, From and a gift card message, duplicate warnings, a
  history of every change, users with magic links (Admin, Adult and Child),
  the present opening screen with 10 card designs and a random pick, theme
  images, and blocking of search engines and AI crawlers.
  [README.md](README.md) describes each part.
- The Microsoft 365 and Cloudflare Access sign-in files are removed
  (`src/access.js`, `src/entra.js`, `src/jwt.js`, `src/member.js`,
  `scripts/setup-access.mjs` and their tests). This app signs in with magic
  links. Caleb chose this on 3 December 2026.
- New public route `/api/health`, which returns `ok`, `build` and `commit`.
  The build number shows at the bottom of the **Menu**.
- New tests in [test/](test/) run the real Worker against an empty local
  database, through wrangler's test harness. They cover numbering,
  duplicates, edits from an old copy, history, opening, restore, every
  child rule, users and links, health, and crawler blocking.
- [scripts/import_art.py](scripts/import_art.py) reads the Cloudflare token
  from `CLOUDFLARE_API_TOKEN` when it is set.
- [CLAUDE.md](CLAUDE.md), [CONTRIBUTING.md](CONTRIBUTING.md),
  [docs/CONFIGURATION.md](docs/CONFIGURATION.md) and
  [docs/SETUP.md](docs/SETUP.md) are rewritten for this app.

### Operator actions
- Auto-deploy is off until the GitHub secrets and variables are added. Do
  [docs/SETUP.md](docs/SETUP.md) section 1, **Turn on auto-deploy**: make a
  Bright Co Cloudflare API token, add the secrets `CLOUDFLARE_API_TOKEN`
  and `CLOUDFLARE_ACCOUNT_ID`, add the variables `D1_DATABASE`, `APP_HOST`
  and `DEPLOY_ENABLED`, then run the **Deploy** workflow once.
- No migration to run. The live database already has migrations 0001 to
  0004.
