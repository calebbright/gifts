# Template: Cloudflare Workers app

The starting point for a Think Technology Australia app on Cloudflare Workers,
with Cloudflare Access (Microsoft 365) for staff sign-in. It carries the
standard rules for Claude (`CLAUDE.md`), a small working Worker, CI, the
deploy on merge to `main`, and the docs every repo keeps.

## What you get

| Path | What it does |
| --- | --- |
| `CLAUDE.md` | The rules every Claude session follows: pull first, PR, merge, deploy, build number, docs, registers, security, writing and design. |
| `wrangler.jsonc` | Worker name, custom domain, static assets, D1 and R2 bindings (commented out until needed), non-secret vars. |
| `src/index.js` | Router: public `/api/health`, staff-only `/api/*` and `/admin`, static pages from `public/`. |
| `src/access.js` | Verifies the Cloudflare Access JWT on every staff request, then applies the member rule (`staffIdentity()`). The default sign-in path. |
| `src/member.js` | The member rule both sign-in paths use: only TTA tenant members (`tid`, `oid`, `acct` = 0, no foreign `idp`, no `#EXT#`, `@thinktechnology.com.au`). Required, no off switch. |
| `src/jwt.js` | Shared JWT checks: RS256 only, signature, issuer, audience, expiry, `nbf`, signing key cache. |
| `src/entra.js` | Reference for an app that signs in to Entra directly (no Access): TTA tenant only, PKCE, sealed cookies. Not wired in; `docs/SETUP.md` section 7 switches an app to it. |
| `scripts/setup-access.mjs` | `npm run setup:access`: creates or updates the app's Access application and policy. Stops if the login method does not pass the Entra claims. |
| `public/` | Static pages. The sample page shows the build. |
| `migrations/0001_init.sql` | First D1 migration: `settings` and `audit_log`. |
| `test/` | Tests for health, the Access checks, the member rule, signing key rotation, the direct Entra sign-in and the Access setup script (`npm test`, no extra packages). |
| `scripts/build-number.sh` | Prints `YYMMDD.N` for a commit (Brisbane date, PR number). |
| `.github/workflows/ci.yml` | CI on each PR and on `main`: audit, dry-run bundle, shellcheck, tests in shards. |
| `.github/workflows/deploy.yml` | On push to `main`: tests, D1 migrations, deploy with the build number, live build check. Off until set up. |
| `CHANGELOG.md`, `CONTRIBUTING.md`, `docs/` | The docs every repo keeps. |

## Start a new repo from this template

You do steps 1 to 32 in your web browser. No terminal is needed until
[docs/SETUP.md](docs/SETUP.md).

### Make the repo

1. Open [onthink/template-cloudflare](https://github.com/onthink/template-cloudflare) in your browser.
2. If GitHub asks you to sign in, sign in with your GitHub account.
3. Select the green **Use this template** button near the top right, then **Create a new repository**.
4. Under **Owner**, choose `onthink`.
5. In **Repository name**, type the app's name in lower case with hyphens instead of spaces, for example `asset-register`. This is `<repo>` in the rest of the steps.
6. Choose **Private**.
7. Select **Create repository**. After a few seconds the new repo's page opens at `https://github.com/onthink/<repo>`.

### Set the app's name and address

8. Open `https://github.com/onthink/<repo>/edit/main/wrangler.jsonc` (the repo's `wrangler.jsonc` file with the pencil, **Edit this file**, selected). An editor shows the file.
9. Find the line `"name": "app",`. Replace `app` with the Worker name, in lower case with hyphens, usually the same as `<repo>`. Keep the quotes and the comma. This is `<app>` in the rest of the steps.
10. Find the line `{ "pattern": "app.ttaconnect.com.au", "custom_domain": true }`. Replace `app.ttaconnect.com.au` with the app's public address, for example `asset-register.ttaconnect.com.au`. Keep the quotes. This is `<host>` in the rest of the steps.
11. Select **Commit changes...** (top right).
12. Leave **Commit directly to the `main` branch** selected, then select **Commit changes**.
13. Open `https://github.com/onthink/<repo>/edit/main/package.json`.
14. Find the line `"name": "app",` and replace `app` with the same Worker name as step 9.
15. Select **Commit changes...**, leave **Commit directly to the `main` branch** selected, then select **Commit changes**.

### Fill in CLAUDE.md and this README

16. Open `https://github.com/onthink/<repo>/edit/main/CLAUDE.md`.
17. Press **Command + F** (Mac) or **Ctrl + F** (Windows) and search for `<`. Replace each `<placeholder>` (for example `<App name>`, `<host>`, `<repo>`) with the app's real value.
18. Delete the lines at the top that start with `> **Template.**`, down to the blank line after them.
19. Select **Commit changes...**, leave **Commit directly to the `main` branch** selected, then select **Commit changes**.
20. Open `https://github.com/onthink/<repo>/edit/main/README.md`.
21. Replace the text with a README for the app: what it does, who uses it, and its address. Keep a link to [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/SETUP.md](docs/SETUP.md).
22. Select **Commit changes...**, leave **Commit directly to the `main` branch** selected, then select **Commit changes**.

### Protect `main`

23. Open `https://github.com/onthink/<repo>/actions` and wait until the latest **CI** run shows a green tick. The check `ci` must have run once before you can pick it in step 30.
24. Open `https://github.com/onthink/<repo>/settings/rules` (the repo's **Settings > Rules > Rulesets**).
25. Select **New ruleset**, then **New branch ruleset**.
26. In **Ruleset Name**, type `main`.
27. Set **Enforcement status** to **Active**.
28. Under **Target branches**, select **Add target**, then **Include default branch**.
29. Tick **Require status checks to pass**.
30. Select **Add checks**, type `ci`, and select **ci** in the list.
31. Select **Create** at the bottom of the page.

### Set up Cloudflare and GitHub

32. Follow [docs/SETUP.md](docs/SETUP.md) from the top. Start with **Before you start**: until the Entra claims reach the Access token, the app refuses everyone.

## Local development

To run the app on your own computer, follow
[Get the repo and run it on your computer](CONTRIBUTING.md#get-the-repo-and-run-it-on-your-computer)
in [CONTRIBUTING.md](CONTRIBUTING.md). It starts at opening a terminal. To
check a change before you push it, follow
[Make a change](CONTRIBUTING.md#make-a-change).

## Change the template itself

Changes to this repo follow `CLAUDE.md` like any other: PR, CI, merge. Nothing
deploys from it, because the Deploy workflow is off until `DEPLOY_ENABLED` is
set. Record each change in `CHANGELOG.md`.
