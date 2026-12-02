# <App name>: project instructions

> **Template.** This repo is the starting point for a Think Technology
> Australia app on Cloudflare Workers. When you start a new repo from it,
> follow the steps in `README.md`, replace every `<placeholder>` in this file,
> then delete this note.

Think Technology Australia's <one line on what the app does> at <host>.
Stack: Cloudflare Workers, D1 (database), R2 (files), static assets from
`public/`. Staff sign-in is Cloudflare Access with Microsoft 365 (Entra ID).
Repo: `onthink/<repo>`.

Read `README.md` first, then `CONTRIBUTING.md` and `docs/CONFIGURATION.md`.

## Say what will change, then get on with it

For any request that changes code, start with a short plain-language summary:
what will change, why, and what the user will notice. Then go straight ahead.
There is no wait for approval. Merging to `main` deploys to production, so the
user reads this summary while the change goes live.

## Workflow: pull, build, PR, merge, deploy

Finish the whole flow on every change. Do not stop after the commit, the push
or the pull request.

1. **Pull first.** Run `git fetch origin main` and merge `origin/main` into the
   session branch before you start. If the session branch's PR has already
   been merged, restart the branch from `origin/main` first.
2. **Build and verify.** Run the same checks CI runs, and fix anything that
   fails: `npm test` and `npx wrangler deploy --dry-run --outdir dist`.
   Add or update tests for any rule or logic change. If the change adds a
   migration, also run `npm run migrate:local`. If you changed a script, run
   `shellcheck -x scripts/*.sh`.
3. **Commit and push** with a clear message: `git push -u origin <branch>`.
4. **Open a PR against `main`, ready for review, not a draft.** A draft cannot
   be merged.
5. **Wait for CI to pass on the head commit.** Subscribe to the PR so CI
   results arrive as events. If CI fails, fix it and push again. Never skip or
   disable a test to get green. Never merge on red.
6. **Merge it yourself** once CI is green and the PR can be merged. Before you
   merge, run `git fetch origin` and `git log --oneline HEAD..origin/main`. If
   that lists anything, merge `main` into the branch, push and wait for CI
   again. Use the `merge` method with the title
   `Merge pull request #<number>: <PR title>`, because the build number is
   read from it. Do not wait for a human approval: the same account cannot
   approve its own PR.
7. **Clean up.** Delete the branch, check the PR shows as merged, unsubscribe
   from the PR and cancel any scheduled check-ins.
8. **Report** in one short message: the PR link, and "This deploys as Build
   YYMMDD.N".

If a merge conflict or branch protection blocks the merge, merge `main` into
the branch and push. If it is still blocked, tell the user what is blocking it
and stop.

## Deploy: every merge to `main` goes live on Cloudflare

Merging to `main` deploys to production. The green CI on the PR is the only
test gate, so keep changes small and tested.

`.github/workflows/deploy.yml` runs on every push to `main`, and can also be
run by hand (`workflow_dispatch`, `main` only). In order, it:

1. runs `npm ci` and the tests
2. works out the build number with `scripts/build-number.sh`
3. applies D1 migrations: `npx wrangler d1 migrations apply <db> --remote`
   (when the `D1_DATABASE` variable is set)
4. deploys the Worker: `npx wrangler deploy --var BUILD:<build> --var COMMIT:<sha>`
5. reads `https://<host>/api/health` until it shows the new build (when the
   `APP_HOST` variable is set), and fails the run if it does not within five
   minutes

It is off until the repository variable `DEPLOY_ENABLED` is `true`. It uses
the GitHub secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. A merge
is usually live within two minutes.

After the merge, confirm the deploy by reading what is live, not the workflow
log. `GET https://<host>/api/health` returns `ok`, `build` and `commit`. When
it shows the new build, post "Build YYMMDD.N is live". If the Deploy workflow
failed, or the build has not changed after 10 minutes, tell the user. Give
them the failed step and a link to the workflow run.

To roll back, run `npx wrangler rollback` (it goes back to the previous
version), or revert the PR and merge the revert. A rollback does not undo a
D1 migration, so every migration must be safe to run alongside the previous
version of the code.

## CI: fast, once per commit

- `.github/workflows/ci.yml` runs on `pull_request` and on push to `main`
  only, so a PR is not built twice for the same commit.
- `concurrency` with `cancel-in-progress: true` cancels the older run when a
  newer commit is pushed.
- Tests run as parallel shards (`node --test --test-shard`, a matrix job).
  One-off checks (dependency audit, `wrangler deploy --dry-run`, shellcheck)
  run once, in their own job.
- The final `ci` job is the one check name branch protection needs. It uses
  `if: always()`, so it fails, rather than skips, when any job fails.
- The dependency audit fails the build.

## Build number

The build is `YYMMDD.N`: the date of the merge commit in Brisbane time
(Australia/Brisbane), then the PR number with no leading zeros. PR 12 merged
on 6 October 2026 is `Build 261006.12`. A commit that did not come from a PR
shows `.0`.

The Deploy workflow works it out with `scripts/build-number.sh` from the
merge commit subject (`Merge pull request #N` or `(#N)`) and passes it to the
Worker as the `BUILD` var. Nothing in the repo holds it and nothing needs
bumping by hand. The app shows it at the bottom of the profile menu (or the
page footer), and `/api/health` returns it.

Always write the build in the chat twice: with the merge message ("This
deploys as Build YYMMDD.N"), and again when health shows it ("Build YYMMDD.N
is live"). Always write it as `Build YYMMDD.N`, never as a bare number.

## Hosting

- Cloudflare account: `69c2a89e81c224a090be4fe5879924d0` (Think Technology
  Australia).
- `wrangler.jsonc` is the source of truth for the Worker: name, custom domain,
  D1 and R2 bindings, and non-secret `vars`. Record the D1 database ID and the
  R2 bucket name in `docs/CONFIGURATION.md` too.
- The custom domain is bound in `wrangler.jsonc` (`custom_domain: true`). The
  first deploy creates the DNS record and certificate. The zone must be in the
  TTA account.
- Staff routes (`/admin`, `/api/*`) are behind Cloudflare Access, with
  Microsoft 365 (Entra ID) as the only identity provider. The Access
  application accepts only **Login with Microsoft Account**
  (`70539966-3a1e-4f10-b93c-a65dca22e20e`) with Instant Auth. Its one policy
  includes `@thinktechnology.com.au` and requires that login method and the
  OIDC claims `acct` = `0` and `tid` = TTA's tenant. No Service Auth rule,
  and never the reusable policy **TTA MCP - Any TTA account**.
  `scripts/setup-access.mjs` sets this up and stops if the login method does
  not pass the claims `tid`, `oid`, `acct` and `idp`.
- The Worker verifies the Access JWT (`ACCESS_TEAM_DOMAIN` =
  `mytta.cloudflareaccess.com`, `ACCESS_AUD`) on every protected request, in
  `src/access.js`, then applies the member rule in `src/member.js`: only
  members of the TTA tenant (`d87e3b32-9e6d-4bba-9733-6af3397b627e`), by
  `tid`, `oid` and `acct` = 0 from the token's `custom` claims, never by
  email alone. Guests are refused (`acct` not 0, an `idp` naming another
  issuer, `#EXT#` in a user name), and so are Access service tokens and any
  email that is not exactly `<name>@thinktechnology.com.au`. The claims are
  required: a token without them is refused, with no off switch and no
  "when present" mode. Keep that check in every app made from the
  template. Protected paths are listed in `assets.run_worker_first`, so the
  Worker checks them before anything is served.
- An app with no Access in front signs in to Entra directly with
  `src/entra.js` (`docs/SETUP.md` section 7): the TTA tenant authority only,
  never `common` or `organizations`, PKCE, sealed cookies, and the same
  member rule. It is not wired in by default.
- Public pages and `/api/health` stay outside Access. Health returns only
  `ok`, build and commit.
- `observability` is on, so the Worker's logs show in the dashboard.

## Document every change in git, in the same PR

Anyone, person or agent, must be able to pick this project up from the repo
alone. A change is not done until the docs say so.

1. **CHANGELOG.md**: newest first. Add a section headed
   `## Build YYMMDD.N (PR N)` for every user-visible or operational change.
   Say what changed, why, and anything an operator must do (new secret,
   binding, migration, Access change).
2. **docs/CONFIGURATION.md**: the single source of truth for vars, secrets
   (names only), bindings, the D1 schema, integrations and Access setup. If
   reality and this file disagree, fix the file in the same PR.
3. **docs/SETUP.md**: first-time Cloudflare setup (GitHub secrets and
   variables, Worker secrets, custom domain, Access, API roles in other
   platforms). Update it when any of those change.
4. **CONTRIBUTING.md**: setup, branching and how to submit changes. Update it
   when the workflow changes.
5. **In-app help and KB articles**: any change to a page, tab, button, setting
   or integration updates its article in the same change. A new page gets a
   new article. Never change the `id` of an article that has shipped.

## Open items go in the register, not in chat

Anything you find that is worth doing but is not part of the request goes in
`docs/planned-changes.md`, in the same change. Each entry has three parts:
what happens now, what the rule should be, and what has to be decided before
it can be built. Say once, in one line, that you added it. Do not raise it
again in later replies. When an item ships, move it under **Done** with its
build number.

Security findings go in `docs/PLANNED-SECURITY-UPDATES.md`, in a table by
severity (ID, finding, severity, effort) with a section for each. Remove the
item when it ships and note it in CHANGELOG.md.

If an open item blocks the request in front of you, that is different. Say so
and ask.

## Security and secrets

- Never store secrets in git. Worker secrets are set with
  `wrangler secret put <NAME>`, sent on stdin, never written to disk or
  printed. Deploy credentials are GitHub repository secrets. Docs name the
  secret or the admin page where it lives, never the value.
- Non-secret settings go in `vars` in `wrangler.jsonc`. Never put a key or
  token there.
- Never commit `.dev.vars`. Keep `.dev.vars.example` up to date with every
  variable, without values.
- API keys saved through the admin page are stored AES-GCM encrypted in D1,
  with the key in the `SETTINGS_KEY` Worker secret. Admin-saved values
  override deploy-time values. Never log decrypted secrets or return them to
  the client.
- Deploy scripts mask secret values in everything they print.
- Integrations with client platforms are read-only unless Caleb says
  otherwise. Sensitive data goes behind an admins-only route or server.
- Identify a person by `tid` and `oid` (`id` from `ttaMember()`), never by
  email alone. A list of admin emails only counts `@thinktechnology.com.au`
  addresses (`isStaffEmail()`). Never make the first person to sign in an
  admin.
- Every admin change is written to the `audit_log` table with the staff
  member's email.
- Client data (ticket text, client names) never goes into a commit, a PR or a
  file in the repo.

## Database migrations (D1)

- Add a new file in `migrations/`, numbered in order: `0002_<what>.sql`.
- Never edit a migration that has shipped.
- Test it locally first: `npm run migrate:local`.
- The Deploy workflow applies migrations before it deploys the Worker, so the
  new schema must also work with the code that is live now. Add columns and
  tables; do not drop or rename in the same change that stops using them.
- Merge `origin/main` before you create a migration, and again before you
  merge the PR. If `main` gained a migration in the meantime, renumber yours.

## Instructions for people

These rules apply to every reply in chat, and to every script, README or
handover that gives a person steps to run. The two link rules apply whenever
you mention a file or a page, even when there are no steps.

- **Spell out every action, from opening a terminal to checking the result,
  and assume no knowledge.** Every set of steps starts where the person is,
  at their desk, and covers each action in order:
  1. Which computer to use (their own computer, or the Mac mini) and how to
     get to it.
  2. How to open a terminal (the window where you type commands). On a Mac:
     press **Command + Space**, type `Terminal`, then press **Return**. On
     Windows: select **Start**, type `Terminal`, then press **Enter**.
  3. How to get the repo onto that computer and into its folder. The first
     time: type `cd ~`, press **Return**, then type
     `gh repo clone onthink/<repo> code/<repo>` and press **Return**. After
     that: type `cd ~/code/<repo>`, press **Return**, then type `git pull`
     and press **Return**. On the Mac mini the app lives in `~/apps/<app>`.
  4. How to check the tools are there (for example type `gh --version` and
     press **Return**), and a link to the one-time computer setup in
     [CONTRIBUTING.md](CONTRIBUTING.md#set-up-your-computer-once) if they are
     not.
  5. The command itself, in its own code block exactly as it is typed,
     followed by "press **Return**".
  6. What the person sees when it worked, and what to do when it did not.

  Never write "run X", "clone the repo", "in the app folder", "set the
  variable" or "restart it" as a step on its own. Name every key, button,
  field and menu exactly as the screen shows it. Explain each term the first
  time you use it. This covers chat replies, READMEs, docs, handovers, PR
  descriptions, CHANGELOG operator actions and every message a script prints
  that tells a person what to do next. A doc may keep the one-time computer
  setup in one section and link to it, but every procedure still starts at
  opening the terminal.
- Always give detailed, numbered steps, one after the other. Never sum up a
  task as one line when it takes more than one action.
- One action per step.
- Every file you mention is a link to that file. In chat, link it on GitHub
  (`https://github.com/onthink/<repo>/blob/main/<path>`, or the PR branch if
  it is not on `main` yet). In a file in the repo, use a relative Markdown
  link (`[docs/CONFIGURATION.md](docs/CONFIGURATION.md)`).
- Every page you mention is a link to that page: a page in this app links
  its live address (for example `https://<host>/admin`), and a page in
  another platform follows the link and menu path rule below.
- Use real values: tenant IDs, client IDs, object IDs, addresses. Never leave
  a `<placeholder>` for a value that is known and is not a secret. Scripts
  default their ID parameters to the real values, so they run with no
  arguments.
- Every step that sends a person to a page gives the link to that page **and**
  the menu path. Use TTA's real account or site in the link (Cloudflare
  account `69c2a89e81c224a090be4fe5879924d0`, ConnectWise
  `https://au.myconnectwise.net`). Where a platform has no direct link, link
  its sign-in page and give the menu path.

## Writing

- Australian English (organise, colour, centre) in UI copy, docs, commits and
  PRs.
- Short sentences and plain words. No jargon, no hype, no em-dashes.
- A team member is always shown by name, never by an ID or login.
- Other ConnectWise tickets are always written as `#12345`.
- Name buttons, tabs and labels exactly as the screen shows them, in bold
  (`**Save**`).

## Design

- Every colour comes from a theme token (a CSS custom property), so light and
  dark mode both work. A colour that does not follow the theme is a bug.
- Reuse the existing styles and components in `public/`. Do not add new UI
  libraries or invent new surfaces.
- **Accent bars are straight with square ends.** Never put a left border on a
  rounded box, and never round a thin bar. If the box is rounded, square off
  that side or draw the bar as its own element.
- No decorative dots, icons or emoji in front of labels or headings. No
  sparkle, rocket or magic wand icons.
- Badges and pills only for a status or a kind, never for decoration.
- Meaning is carried by text labels, never by colour alone.
- Every settings field has an info tip that says what input it expects and
  what it changes.
- Layouts must work at phone width. Public pages are often opened from a
  phone.

## House rules log

New standing rules go here with who set them and the date, for example
"Caleb's rule, 14 October 2026: ...". Add the rule to the matching section
above as well.

- Caleb's rule, 3 November 2026: always give detailed step-by-step
  instructions. Every file you mention is a link to the file, and every page
  you mention is a link to the page. Added to **Instructions for people**.
- Caleb's rule, 14 November 2026: Microsoft 365 sign-in always restricts
  to TTA tenant members. The `tid`, `oid` and `acct` checks are required,
  with no off switch, on both paths: Cloudflare Access (the default) and
  the direct Entra reference (`src/entra.js`). The Access setup
  (`scripts/setup-access.mjs`) allows only the Microsoft login method and
  requires `acct` = 0 and `tid`. Added to **Hosting** and **Security and
  secrets**.
- Caleb's rule, 18 November 2026: spell out every instruction step by step
  with no assumed knowledge, from opening a terminal and getting the repo to
  running the command and checking the result. This applies to every
  instruction, in chat and in every file. Added to **Instructions for
  people**.
