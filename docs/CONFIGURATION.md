# Configuration

The single source of truth for settings, bindings, the database and sign-in.
If what is live and this file disagree, fix this file in the same pull
request.

## Hosting

| Item | Value |
| --- | --- |
| Address | <https://gifts.brightco.au> |
| Cloudflare account | Bright Co (`4720a0f8c12a2eedd510a9d67c733bd3`) |
| Worker | `gift-list` |
| Custom domain | `gifts.brightco.au`, in the `brightco.au` zone (`custom_domain: true` in [wrangler.jsonc](../wrangler.jsonc)) |
| `workers.dev` address | Off (`workers_dev: false`) |
| Logs | On (`observability`). See [Workers & Pages](https://dash.cloudflare.com/4720a0f8c12a2eedd510a9d67c733bd3/workers-and-pages) > **gift-list** > **Observability** |
| GitHub repo | [calebbright/gifts](https://github.com/calebbright/gifts) |

The page is one HTML file, [src/index.html](../src/index.html), bundled into
the Worker as text (the `rules` entry in `wrangler.jsonc`). There are no
static asset uploads.

## Worker vars (`wrangler.jsonc`, in git, no secrets)

| Name | What it does |
| --- | --- |
| `BUILD` | The build number, `YYMMDD.N`. `dev` in git. The Deploy workflow sets it on every deploy. Shown at the bottom of the **Menu** and by `/api/health`. |
| `COMMIT` | The short commit the build came from. Empty in git. Set by the Deploy workflow. Returned by `/api/health`. |

## Worker secrets

None. The app has no API keys. Sign-in uses magic links stored as hashes in
D1 (see **Sign-in** below).

## Bindings

| Binding | Kind | Resource |
| --- | --- | --- |
| `DB` | D1 database | `gift-list`, ID `29eb3d0a-9395-4d83-97e1-ab9e318c7983` |

There is no R2 bucket. Theme images are stored in the D1 `art` table.

## GitHub secrets and variables

Set at [Settings > Secrets and variables > Actions](https://github.com/calebbright/gifts/settings/secrets/actions).
[docs/SETUP.md](SETUP.md) section 1 has the steps.

| Name | Kind | Value |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | Secret | A Bright Co API token: Workers Scripts Edit, D1 Edit, Workers Routes Edit on `brightco.au`. The Deploy workflow checks it first with [scripts/check-cloudflare-token.sh](../scripts/check-cloudflare-token.sh) |
| `CLOUDFLARE_ACCOUNT_ID` | Secret | Not used since Build 261203.3. The account ID comes from `account_id` in [wrangler.jsonc](../wrangler.jsonc). It does no harm if it is still set |
| `DEPLOY_ENABLED` | Variable | `true` turns the Deploy workflow on |
| `D1_DATABASE` | Variable | `gift-list`. The Deploy workflow applies migrations to it |
| `APP_HOST` | Variable | `gifts.brightco.au`. The Deploy workflow checks the live build there |

## D1 schema

Migrations are in [migrations/](../migrations/). The Deploy workflow applies
them before it deploys the Worker.

| Migration | Change |
| --- | --- |
| `0001_init.sql` | `users`, `presents` and `history` tables and their indexes |
| `0002_opened.sql` | `presents.opened_at` and `presents.opened_by` |
| `0003_art.sql` | `art` table for theme images |
| `0004_child.sql` | `users.is_child` |

### `users`

| Column | Meaning |
| --- | --- |
| `id` | Row ID |
| `name` | Display name, unique ignoring case |
| `is_admin` | 1 for an admin |
| `is_child` | 1 for a child (limited view, see below) |
| `active` | 0 turns the user off. Their link stops working |
| `token_hash` | SHA-256 of the user's magic link token. The token itself is never stored |
| `link_created_at` | When the current link was made |
| `last_seen_at` | Last visit, updated at most every 10 minutes |
| `created_at`, `created_by` | When and by which admin the user was added |

### `presents`

| Column | Meaning |
| --- | --- |
| `id` | Row ID |
| `number` | The number written on the present. Unique and never reused |
| `recipient` | Who the present is **For** |
| `giver` | Who the present is **From** |
| `message` | Gift card message, up to 500 characters |
| `deleted` | 1 when removed. Removed presents keep their number and can be restored by an admin |
| `version` | Goes up by one on each change. An edit from an older copy is refused, so two people cannot overwrite each other |
| `created_at`, `created_by`, `updated_at`, `updated_by` | Who added and last changed it, and when |
| `opened_at`, `opened_by` | When and by whom it was marked as opened |

### `history`

One row per change: `created`, `updated`, `removed`, `restored`, `opened` or
`unopened`, with the present's number, the user and, for edits, the old and
new values as JSON in `changes`.

### `art`

Theme images. `slot` is `header`, `inside` or `card-1` to `card-10`. `data`
is the JPEG as base64 text. `panel` is the card's background colour.
[docs/SETUP.md](SETUP.md) section 4 explains how images are loaded.

## Sign-in

- There are no passwords and no Microsoft 365 sign-in. Caleb chose magic
  links for this family app on 3 December 2026.
- An admin adds a user in **Menu > Admin > + Add user** and gets a link like
  `https://gifts.brightco.au/l/<token>`. The token is 24 random bytes. Only
  its SHA-256 hash is stored.
- Opening the link sets the `gl_session` cookie (HttpOnly, Secure,
  SameSite=Lax, one year). A bad or turned-off link goes to the sign-in
  screen.
- **Manage > Make a new magic link** in **Admin** replaces a user's link.
  The old one stops working straight away.
- Every write must carry the header `x-requested-with: gift-list`. The page
  always sends it; another site cannot, so cross-site writes are blocked.
- The first admin is Caleb. Admins cannot remove their own admin access or
  turn themselves off.

### Roles

| Role | Can do |
| --- | --- |
| Admin | Everything, plus users, magic links and restoring removed presents |
| Adult | Add, change and remove any present, open presents, see People and History, download the list |
| Child | Add presents, and change or remove only their own. Sees only their own presents and the total count. Name suggestions show names only. No opening screen, History, People or download |

The server enforces the child rules, not just the page. The tests in
[test/presents.test.js](../test/presents.test.js) check each one.

## Public routes

| Path | What it returns |
| --- | --- |
| `/` | The page |
| `/l/<token>` | Signs in with a magic link |
| `/logout` | Signs out on this device |
| `/api/health` | `ok`, `build` and `commit` only |
| `/art/manifest.json`, `/art/<slot>` | Theme images, so the sign-in screen can show them |
| `/robots.txt` | Turns every crawler away |

Everything else under `/api/` needs a magic link sign-in.

## Keeping it out of search and AI

- Every response has `x-robots-tag: noindex, nofollow, noarchive, nosnippet, noimageindex, notranslate, noai, noimageai`
  and `tdm-reservation: 1`. The page has the same in its meta tags.
- Known search and AI crawlers get `403` (the `BOT_UA` list in
  [src/worker.js](../src/worker.js)).
- Cloudflare's managed robots.txt is on for the whole `brightco.au` zone, so
  `https://gifts.brightco.au/robots.txt` shows Cloudflare's version rather
  than the app's. Caleb chose to leave that zone setting as it is.

## Integrations

None.
