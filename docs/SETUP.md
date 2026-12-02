# Cloudflare setup

First-time setup for this app. All steps happen in the **Think Technology
Australia** Cloudflare account (`69c2a89e81c224a090be4fe5879924d0`) unless
noted. Replace `<app>`, `<host>` and `<repo>` with this app's Worker name,
public address and GitHub repo name, as you chose them in
[README.md](../README.md) steps 5, 9 and 10.

Some steps happen in your web browser and some in a terminal. A terminal is
the window where you type commands. On a Mac you press **Return** after each
command; on Windows the same key is called **Enter**. Before your first
terminal step, do [Set up your computer (once)](../CONTRIBUTING.md#set-up-your-computer-once)
if you have not already.

## Before you start: the Entra claims (one-off, for the whole TTA account)

**An app built from this template refuses everyone until this is done.** The
Worker lets a person in only when the Access token says they are a member of
TTA's tenant (`tid`, `oid` and `acct` = `0`). Access only puts those claims
in its token once the login method passes them. As of 14 November 2026 the
**Login with Microsoft Account** login method passes none. The steps below
are done once for the account, not once per app. Skip them if someone has
already done them: step 12 shows whether they have. You need an Entra admin
role that can edit app registrations, and Cloudflare Zero Trust admin
access.

1. In your web browser, open [Cloudflare SSO > Token configuration](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationMenuBlade/~/TokenConfiguration/appId/30ce0fc5-55d2-4388-9bd4-5f590f584320) (Entra admin centre > Identity > Applications > App registrations > All applications > Cloudflare SSO > Token configuration). Sign in with your TTA admin account if it asks.
2. Select **Add optional claim**.
3. Select **ID**.
4. Tick **acct** and **upn**.
5. Select **Add**. If Entra asks to add the Microsoft Graph profile permission, tick it and select **Add**.
6. Open [Cloudflare Zero Trust](https://one.dash.cloudflare.com/69c2a89e81c224a090be4fe5879924d0/) for the Think Technology Australia account. Sign in if it asks.
7. Go to **Integrations > Identity providers** (older menus: **Settings > Authentication > Login methods**).
8. Select **Login with Microsoft Account**, then **Edit**.
9. Under **Optional configurations > OIDC Claims**, add `tid`, `oid`, `acct`, `idp` and `upn`, in that order. Type each one and press **Return** (Enter on Windows) after it. Do not add `groups`: Access cuts its custom claims after about 1 KB.
10. Select **Save**.
11. Select **Test** and sign in as yourself.
12. Check that `oidc_fields` shows `tid` as `d87e3b32-9e6d-4bba-9733-6af3397b627e` and `acct` as `0`. If `oidc_fields` is missing or empty, go back to step 1 and check each claim was saved.

Also check that the Conditional Access policy **Block guests from TTA staff
apps** is on and includes **Cloudflare SSO**
(`30ce0fc5-55d2-4388-9bd4-5f590f584320`):

13. Open [Conditional Access policies](https://entra.microsoft.com/#view/Microsoft_AAD_ConditionalAccess/ConditionalAccessBlade/~/Policies) (Entra admin centre > Protection > Conditional Access > Policies).
14. Select **Block guests from TTA staff apps** and check that **Target resources** lists **Cloudflare SSO** and **Enable policy** is **On**. If either is not, tell the Entra administrator before you go on.

## 1. Cloudflare API token for GitHub

GitHub uses this token to deploy the app. You do this in your browser.

1. Open [Cloudflare > My Profile > API Tokens](https://dash.cloudflare.com/profile/api-tokens). Sign in if it asks.
2. Select **Create Token**.
3. Next to **Create Custom Token**, select **Get started**.
4. In **Token name**, type `GitHub deploy: <app>`.
5. Under **Permissions**, set the first row to **Account**, **Workers Scripts**, **Edit**.
6. Select **+ Add more** and set the new row to **Account**, **D1**, **Edit**.
7. Select **+ Add more** and set the new row to **Account**, **Workers R2 Storage**, **Edit**.
8. Select **+ Add more** and set the new row to **Zone**, **Workers Routes**, **Edit**.
9. Under **Account Resources**, choose **Include** and **Think Technology Australia**.
10. Under **Zone Resources**, choose **Include**, **Specific zone**, and the zone of `<host>` (for example `ttaconnect.com.au`).
11. Select **Continue to summary**, then **Create Token**.
12. Select **Copy** next to the token. Cloudflare shows it only once, so keep this tab open until you finish section 2.

## 2. GitHub secrets and variables

You do this in your browser.

1. Open the repo's [Settings > Secrets and variables > Actions](https://github.com/onthink/<repo>/settings/secrets/actions).
2. Select **New repository secret**.
3. In **Name**, type `CLOUDFLARE_API_TOKEN`.
4. Click in **Secret** and paste the token from section 1 (**Command + V** on a Mac, **Ctrl + V** on Windows).
5. Select **Add secret**.
6. Select **New repository secret** again.
7. In **Name**, type `CLOUDFLARE_ACCOUNT_ID`. In **Secret**, type `69c2a89e81c224a090be4fe5879924d0`.
8. Select **Add secret**.
9. Open the **Variables** tab ([link](https://github.com/onthink/<repo>/settings/variables/actions)).
10. Select **New repository variable**.
11. In **Name**, type `APP_HOST`. In **Value**, type `<host>` (for example `asset-register.ttaconnect.com.au`, with no `https://`).
12. Select **Add variable**. Each deploy now checks the live build at that address.
13. Do not add `DEPLOY_ENABLED` yet. Section 6 does that.

## 3. D1 database and R2 bucket (only if the app needs them)

A D1 database stores the app's data. An R2 bucket stores files. Skip this
section if the app needs neither.

### Make them

1. Open a terminal. On a Mac: press **Command + Space**, type `Terminal`, then press **Return**. On Windows: select **Start**, type `Terminal`, then press **Enter**.
2. Type this and press **Return**. It moves you to your home folder.

   ```bash
   cd ~
   ```

3. If this is the first time you use this repo on this computer, type this and press **Return**. It copies the repo down. If it says the folder already exists, go on to step 4.

   ```bash
   gh repo clone onthink/<repo> code/<repo>
   ```

4. Type this and press **Return**. It moves you into the repo folder.

   ```bash
   cd ~/code/<repo>
   ```

5. Type this and press **Return**. It gets the latest version. You see `Already up to date.` or a list of changed files.

   ```bash
   git pull
   ```

6. Type this and press **Return**. It downloads the packages, including `wrangler`, Cloudflare's command line. Wait until it says `added` or `up to date`.

   ```bash
   npm install
   ```

7. Type this and press **Return**. It signs `wrangler` in to Cloudflare.

   ```bash
   npx wrangler login
   ```

8. Your browser opens a Cloudflare page that asks whether to allow Wrangler. Sign in if it asks, then select **Allow**. The page says you have granted authorisation, and the terminal says `Successfully logged in`.
9. Tell `wrangler` which account to use, for this terminal window only. On a Mac, type this and press **Return**:

   ```bash
   export CLOUDFLARE_ACCOUNT_ID=69c2a89e81c224a090be4fe5879924d0
   ```

   On Windows, type this and press **Enter**:

   ```powershell
   $env:CLOUDFLARE_ACCOUNT_ID = "69c2a89e81c224a090be4fe5879924d0"
   ```

10. Type this and press **Return** to check. It lists your accounts. **Think Technology Australia** with the ID `69c2a89e81c224a090be4fe5879924d0` must be in the list. If it says you are not authenticated, go back to step 7.

    ```bash
    npx wrangler whoami
    ```

11. Type this, with the Worker name in place of `<app>`, and press **Return**. It makes the database.

    ```bash
    npx wrangler d1 create <app>
    ```

12. It prints a block with `"database_id"` and a long ID. Copy the ID (the part inside the quotes after `database_id`). If it asks whether to add the database to your configuration file, type `n` and press **Return**: step 16 adds it.
13. If the app stores files, type this, with the Worker name in place of `<app>`, and press **Return**. It makes the bucket. It says it created the bucket `<app>-files`. If it asks whether to add it to your configuration file, type `n` and press **Return**.

    ```bash
    npx wrangler r2 bucket create <app>-files
    ```

14. You can check both in [Workers & Pages > D1](https://dash.cloudflare.com/69c2a89e81c224a090be4fe5879924d0/workers/d1) and [R2](https://dash.cloudflare.com/69c2a89e81c224a090be4fe5879924d0/r2/overview).

### Add them to the app

15. In your browser, open `https://github.com/onthink/<repo>/edit/main/wrangler.jsonc`. An editor shows the file.
16. Find these three lines:

    ```jsonc
    // "d1_databases": [
    //   { "binding": "DB", "database_name": "app", "database_id": "<from wrangler d1 create app>" }
    // ],
    ```

    Delete `// ` at the start of each one. Replace `app` after `database_name` with the Worker name, and replace `<from wrangler d1 create app>` with the ID from step 12. Keep the quotes.
17. If you made a bucket in step 13, find the three `// "r2_buckets"` lines below them. Delete `// ` at the start of each one, and replace `app-files` with `<app>-files`.
18. Select **Commit changes...** (top right).
19. Select **Create a new branch for this commit and start a pull request**, then select **Propose changes**.
20. On the next page, select **Create pull request**.
21. Wait until the page shows **All checks have passed**. If a check shows a red cross, select **Details**, read the error, and fix the line it names (usually a missing quote or comma).
22. Select **Merge pull request**, then **Confirm merge**.
23. Open the repo's [Variables](https://github.com/onthink/<repo>/settings/variables/actions) page, select **New repository variable**, type `D1_DATABASE` in **Name** and `DB` in **Value**, then select **Add variable**. The Deploy workflow now applies migrations.
24. Open `https://github.com/onthink/<repo>/edit/main/docs/CONFIGURATION.md`. In the **Bindings** table, replace `<app>` and `<database_id>` with the database name and ID, change `<app>-files` to the bucket name, and delete `Not bound yet.` on each row you set up.
25. Do steps 18 to 22 again to merge that change.

## 4. Worker secrets

A Worker secret is a value only the running app can read. `SETTINGS_KEY`
encrypts the API keys staff save in the admin page.

1. Open a terminal. On a Mac: press **Command + Space**, type `Terminal`, then press **Return**. On Windows: select **Start**, type `Terminal`, then press **Enter**.
2. Type this and press **Return**:

   ```bash
   cd ~
   ```

3. If this is the first time you use this repo on this computer, type this and press **Return**. If it says the folder already exists, go on to step 4.

   ```bash
   gh repo clone onthink/<repo> code/<repo>
   ```

4. Type this and press **Return**:

   ```bash
   cd ~/code/<repo>
   ```

5. Type this and press **Return**:

   ```bash
   git pull
   ```

6. Type this and press **Return**, then wait until it says `added` or `up to date`:

   ```bash
   npm install
   ```

7. Type this and press **Return**. If it says you are not authenticated, do section 3 steps 7 and 8 first.

   ```bash
   npx wrangler whoami
   ```

8. On a Mac, type this and press **Return**:

   ```bash
   export CLOUDFLARE_ACCOUNT_ID=69c2a89e81c224a090be4fe5879924d0
   ```

   On Windows, type this and press **Enter**:

   ```powershell
   $env:CLOUDFLARE_ACCOUNT_ID = "69c2a89e81c224a090be4fe5879924d0"
   ```

9. Type this and press **Return**. It prints a new random key on one line.

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

10. Select the key with your mouse and copy it (**Command + C** on a Mac; on Windows, selecting it copies it).
11. Save the key in IT Glue now, as a password named `<app> SETTINGS_KEY`. Without it, API keys saved in the admin page cannot be decrypted.
12. Type this and press **Return**:

    ```bash
    npx wrangler secret put SETTINGS_KEY
    ```

13. If it says there is no Worker called `<app>` and asks whether to create one, type `y` and press **Return**.
14. When it says **Enter a secret value**, paste the key (**Command + V** on a Mac, **Ctrl + V** on Windows) and press **Return**. Nothing shows while you paste. That is normal.
15. It says **Success! Uploaded secret SETTINGS_KEY**. If it shows an error instead, check step 8 and try steps 12 to 14 again.

Other platform keys (for example ConnectWise) are entered in the admin page,
where they are stored encrypted. To add a deploy-time fallback for one, do
steps 1 to 8, then steps 12 to 15 with the secret's name in place of
`SETTINGS_KEY`, and paste its value at step 14. List its name in
[docs/CONFIGURATION.md](CONFIGURATION.md) under **Worker secrets**.

## 5. Cloudflare Access (Microsoft 365 sign-in)

The Access application lets only TTA members reach `/admin` and `/api`. The
Worker checks the same thing again on every request
([src/member.js](../src/member.js)), so a loose policy alone never lets
anyone in. Use the script (5a) or do it by hand (5b). Both give the same
result.

### 5a. With the script

Make a token for the script, in your browser:

1. Open [Cloudflare > My Profile > API Tokens](https://dash.cloudflare.com/profile/api-tokens). Sign in if it asks.
2. Select **Create Token**, then **Get started** next to **Create Custom Token**.
3. In **Token name**, type `Access setup: <app>`.
4. Under **Permissions**, set the first row to **Account**, **Access: Apps and Policies**, **Edit**.
5. Select **+ Add more** and set the new row to **Account**, **Access: Organizations, Identity Providers, and Groups**, **Read**.
6. Under **Account Resources**, choose **Include** and **Think Technology Australia**.
7. Select **Continue to summary**, then **Create Token**.
8. Select **Copy** next to the token. Keep this tab open.
9. Open `https://github.com/onthink/<repo>/blob/main/wrangler.jsonc` and check that `"name"` and the route `"pattern"` are this app's, not the template's `app` and `app.ttaconnect.com.au`. If they are the template's, do [README.md](../README.md) steps 8 to 12 first.

Run the script, in a terminal:

10. Open a terminal. On a Mac: press **Command + Space**, type `Terminal`, then press **Return**. On Windows: select **Start**, type `Terminal`, then press **Enter**.
11. Type `cd ~` and press **Return**.
12. If this is the first time you use this repo on this computer, type this and press **Return**. If it says the folder already exists, go on to step 13.

    ```bash
    gh repo clone onthink/<repo> code/<repo>
    ```

13. Type `cd ~/code/<repo>` and press **Return**.
14. Type `git pull` and press **Return**.
15. Give the script the token, for this terminal window only. On a Mac, type this, paste the token in place of `<the token>` (keep the quotes), and press **Return**:

    ```bash
    export CLOUDFLARE_API_TOKEN='<the token>'
    ```

    On Windows, type this, paste the token in place of `<the token>` (keep the quotes), and press **Enter**:

    ```powershell
    $env:CLOUDFLARE_API_TOKEN = '<the token>'
    ```

16. Type this and press **Return**. It is a dry run: it reads the login method and the existing app, and changes nothing.

    ```bash
    node scripts/setup-access.mjs --dry-run
    ```

17. Check what it prints:
    - **It worked** when it says `Login with Microsoft Account passes tid, oid, acct and idp.` and then `Would create the application` (or `Would update application`) and `Would create the policy`. Go on to step 18.
    - If it says **Login with Microsoft Account is not ready**, do **Before you start** at the top of this page, then do step 16 again.
    - If it says **Set CLOUDFLARE_API_TOKEN**, do step 15 again.
    - If it says **Set "name" and the route pattern in wrangler.jsonc**, do step 9.
    - If it says `failed (403)`, the token is missing a permission: do steps 1 to 8 again, then step 15.
18. Type this and press **Return**. This time it creates or updates the Access application and its policy.

    ```bash
    node scripts/setup-access.mjs
    ```

19. It says `Created application` (or `Updated application`), then `Created policy` (or `Updated policy`), then `Audience (AUD) tag:` and a long code. Select the code and copy it.
20. If instead it says **The application also has other policies**, open [Zero Trust > Access > Applications](https://one.dash.cloudflare.com/69c2a89e81c224a090be4fe5879924d0/access/apps), select the app, open **Policies**, and remove each policy it named. Then do step 18 again.
21. Close the terminal window. This also clears the token from it.

Put the Audience (AUD) tag in the app, in your browser:

22. Open `https://github.com/onthink/<repo>/edit/main/wrangler.jsonc`.
23. Find the line `"ACCESS_AUD": "",`. Paste the code from step 19 between the two quotes, so it reads `"ACCESS_AUD": "` then the code then `",`.
24. Select **Commit changes...**, then **Create a new branch for this commit and start a pull request**, then **Propose changes**.
25. Select **Create pull request**.
26. Wait until the page shows **All checks have passed**, then select **Merge pull request** and **Confirm merge**.
27. Go back to the [API Tokens](https://dash.cloudflare.com/profile/api-tokens) page. Next to `Access setup: <app>`, select the **...** menu, then **Delete**, and confirm. Or, if you will run the script again, save the token in IT Glue and keep it.

The script is [scripts/setup-access.mjs](../scripts/setup-access.mjs). It is
safe to run again: it finds the application by name and updates it and its
policy in place. It never attaches a reusable policy, and it stops if the
application has any other policy, so you can remove it. `--name` and `--host`
override the values from `wrangler.jsonc` (add them after the script name in
step 16 or 18, for example `node scripts/setup-access.mjs --dry-run --name "Asset register"`).
`--skip-claims-check` works only with `--dry-run`. `npm run setup:access`
runs the same script.

### 5b. By hand

All in your browser.

1. Open [Zero Trust > Access > Applications](https://one.dash.cloudflare.com/69c2a89e81c224a090be4fe5879924d0/access/apps) (newer menus: **Access controls > Applications**). Sign in if it asks.
2. Select **Add an application**, then **Self-hosted**.
3. In **Application name**, type the app's name.
4. Add two destinations: `<host>/admin` and `<host>/api`. For each, type the address in the domain and path fields, then select **Add public hostname** (or **+ Add**) for the next. To protect the whole site instead, use `<host>` and add a second Access application for `<host>/api/health` with a **Bypass** policy for **Everyone**, so health stays public.
5. Under login methods, turn off **Accept all available identity providers**.
6. Tick only **Login with Microsoft Account**.
7. Turn on **Instant Auth**.
8. Add a new policy for this application. Name it `TTA members (Microsoft)` and set **Action** to **Allow**.
9. Under **Include**, add **Emails ending in** with the value `@thinktechnology.com.au`.
10. Under **Require**, add **Login Methods** with **Login with Microsoft Account**.
11. Under **Require**, add **OIDC Claim** with the name `acct` and the value `0`.
12. Under **Require**, add **OIDC Claim** with the name `tid` and the value `d87e3b32-9e6d-4bba-9733-6af3397b627e`.
13. Save the policy. Do not add a **Service Auth** rule or a second policy, and never attach the reusable policy **TTA MCP - Any TTA account** (guests pass it). The Worker refuses service tokens anyway.
14. Save the application, open its **Overview** tab, and copy the **Audience (AUD) tag**.
15. Do 5a steps 22 to 26 to put it in `ACCESS_AUD`.

`ACCESS_TEAM_DOMAIN` is already `mytta.cloudflareaccess.com`.

### 5c. Check it

Do this after section 6, once the app is live.

1. Open a private browser window: in Safari choose **File > New Private Window**; in Chrome press **Command + Shift + N** (Mac) or **Ctrl + Shift + N** (Windows); in Edge press **Ctrl + Shift + N**.
2. Open `https://<host>/admin`.
3. Sign in with your `@thinktechnology.com.au` account. You should get in.
4. Open `https://<host>/api/me`. It should show your email and name.

If you get **Sign in required.**, the token has no Entra claims:

5. Check **Before you start** step 12.
6. Open `https://mytta.cloudflareaccess.com/cdn-cgi/access/logout` to sign out.
7. Close the private window, then do steps 1 to 4 again.

## 6. Turn on deploys

All in your browser.

1. Open the repo's [Settings > Secrets and variables > Actions > Variables](https://github.com/onthink/<repo>/settings/variables/actions).
2. Select **New repository variable**.
3. In **Name**, type `DEPLOY_ENABLED`. In **Value**, type `true`.
4. Select **Add variable**.
5. Open the repo's [Actions](https://github.com/onthink/<repo>/actions) tab.
6. In the list on the left, select **Deploy**.
7. Select **Run workflow** (on the right). Leave **Branch** as `main`, then select the green **Run workflow** button.
8. Wait about a minute, then refresh the page. A new run appears. Wait until it shows a green tick. If it shows a red cross, select the run, select **deploy**, open the step with the red cross, and read the error. A missing secret means section 2 needs doing again.
9. Open `https://<host>/api/health`. It shows `"ok":true` and `"build":` with a number such as `261118.0`.

The first deploy creates the custom domain's DNS record and certificate. You
can see the Worker in [Workers & Pages](https://dash.cloudflare.com/69c2a89e81c224a090be4fe5879924d0/workers-and-pages).

From now on every merge to `main` deploys itself. Now do 5c to check
sign-in.

## 7. Sign in to Entra directly (no Access)

Only for an app that cannot sit behind Cloudflare Access, as Pulse does. The
template's reference is [src/entra.js](../src/entra.js). It is not wired in:
nothing changes until you do the steps below. It signs in at TTA's tenant
only, with the authorisation code flow and PKCE, checks the ID token against
the tenant's keys, then applies the same member rule as the Access path
([src/member.js](../src/member.js)). Its tests are in
[test/entra.test.js](../test/entra.test.js).

### 7a. Register the app in Entra

All in your browser.

1. Open [App registrations](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade) (Entra admin centre > Identity > Applications > App registrations). Sign in with your TTA admin account if it asks.
2. Select **New registration**.
3. In **Name**, type the app's name.
4. Under **Supported account types**, select **Accounts in this organizational directory only (Think Technology Australia only - Single tenant)**. Never a multitenant option.
5. Under **Redirect URI**, select **Web** and type `https://<host>/auth/callback`.
6. Select **Register**.
7. On **Overview**, copy the **Application (client) ID** and keep it for 7c. Check **Directory (tenant) ID** is `d87e3b32-9e6d-4bba-9733-6af3397b627e`.
8. Select **Certificates & secrets**, then **New client secret**.
9. Type a description, pick an expiry, and select **Add**. Copy the **Value** now: Entra shows it only once. Save it in IT Glue as a password named `<app> ENTRA_CLIENT_SECRET`.
10. Select **Token configuration**, then **Add optional claim**.
11. Select **ID**, tick **acct** and **upn**, and **idp** if the list shows it (Entra sends `idp` for guests by itself), then select **Add**. If Entra asks to add the Microsoft Graph profile permission, tick it and select **Add**.

### 7b. Allow staff only

All in your browser.

1. Open [Enterprise applications](https://entra.microsoft.com/#view/Microsoft_AAD_IAM/StartboardApplicationsMenuBlade/~/AppAppsPreview) (Entra admin centre > Identity > Applications > Enterprise applications).
2. Search for the app's name and select it.
3. Select **Users and groups**, then **Add user/group**.
4. Pick the staff group (for example **TTA All**), then select **Assign**. **TTA All** leaves out admin accounts with no job title, so add those by name.
5. Select **Properties**.
6. Set **Assignment required?** to **Yes**.
7. Select **Save**.
8. Open [Conditional Access policies](https://entra.microsoft.com/#view/Microsoft_AAD_ConditionalAccess/ConditionalAccessBlade/~/Policies) (Entra admin centre > Protection > Conditional Access > Policies).
9. Select **Block guests from TTA staff apps**.
10. Under **Target resources**, add the new app, then select **Select**.
11. Select **Save**.

### 7c. Switch the Worker over

Set the Worker secrets, in a terminal:

1. Open a terminal. On a Mac: press **Command + Space**, type `Terminal`, then press **Return**. On Windows: select **Start**, type `Terminal`, then press **Enter**.
2. Type `cd ~` and press **Return**.
3. If this is the first time you use this repo on this computer, type `gh repo clone onthink/<repo> code/<repo>` and press **Return**. If it says the folder already exists, go on to step 4.
4. Type `cd ~/code/<repo>` and press **Return**.
5. Type `git pull` and press **Return**.
6. Type `npm install` and press **Return**. Wait until it says `added` or `up to date`.
7. Type `npx wrangler whoami` and press **Return**. If it says you are not authenticated, do section 3 steps 7 and 8.
8. On a Mac, type `export CLOUDFLARE_ACCOUNT_ID=69c2a89e81c224a090be4fe5879924d0` and press **Return**. On Windows, type `$env:CLOUDFLARE_ACCOUNT_ID = "69c2a89e81c224a090be4fe5879924d0"` and press **Enter**.
9. Type this and press **Return**:

   ```bash
   npx wrangler secret put ENTRA_CLIENT_SECRET
   ```

10. When it says **Enter a secret value**, paste the client secret from 7a step 9 and press **Return**. It says **Success! Uploaded secret ENTRA_CLIENT_SECRET**.
11. Type this and press **Return**. It prints a new random key.

    ```bash
    node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
    ```

12. Copy the key and save it in IT Glue as a password named `<app> SESSION_KEY`.
13. Type this and press **Return**:

    ```bash
    npx wrangler secret put SESSION_KEY
    ```

14. When it says **Enter a secret value**, paste the key from step 11 and press **Return**. It says **Success! Uploaded secret SESSION_KEY**.

Change the code, in your browser:

15. Open `https://github.com/onthink/<repo>/edit/main/wrangler.jsonc`.
16. Find the line `// "ENTRA_CLIENT_ID": "",`. Delete `// ` at the start, and paste the client ID from 7a step 7 between the two quotes.
17. Find the line `"run_worker_first": ["/api/*", "/admin", "/admin/*"]` and change it to `"run_worker_first": ["/api/*", "/admin", "/admin/*", "/auth/*"]`.
18. Delete the two lines `"ACCESS_TEAM_DOMAIN": ...` and `"ACCESS_AUD": ...`.
19. Select **Commit changes...**, then **Create a new branch for this commit and start a pull request**, then **Propose changes**. Note the branch name the next page shows (for example `yourname-patch-1`). Do not merge it yet.
20. Open `https://github.com/onthink/<repo>/edit/<branch name from step 19>/src/index.js`.
21. Change the import and the staff check to this:

    ```js
    import { handleEntraAuth, entraSession, loginUrl } from './entra.js';
    import { SignInError } from './jwt.js';

    // in fetch(), before the STAFF_ONLY check:
    if (url.pathname.startsWith('/auth/')) {
      const res = await handleEntraAuth(request, env);
      if (res) return res;
    }

    // in the STAFF_ONLY block, in place of verifyAccessJwt():
    try {
      user = await entraSession(request, env);
    } catch (err) {
      if (!(err instanceof SignInError)) throw err;
      if (url.pathname.startsWith('/admin')) return Response.redirect(loginUrl(request), 302);
      return json({ error: 'Sign in required.' }, 401);
    }
    ```

22. Add a **Sign out** button that links to `/auth/logout` on the admin page.
23. Select **Commit changes...**, leave **Commit directly to the** branch from step 19 selected, then select **Commit changes**.
24. Open `https://github.com/onthink/<repo>/edit/<branch name from step 19>/docs/CONFIGURATION.md`, change the **Auth** section to say the app signs in to Entra directly, then commit to the same branch as in step 23.
25. Open `https://github.com/onthink/<repo>/pulls`, select the pull request, and wait until it shows **All checks have passed**. If a check fails, select **Details**, read the error and fix the file it names.
26. Select **Merge pull request**, then **Confirm merge**. The app deploys within about two minutes.
27. If the app has an Access application, open [Zero Trust > Access > Applications](https://one.dash.cloudflare.com/69c2a89e81c224a090be4fe5879924d0/access/apps), select the **...** menu next to it, select **Delete**, and confirm.
28. Open `https://<host>/admin` in a private window (5c step 1). It sends you to Microsoft to sign in, then back to the app.

The session lasts one hour (`SESSION_TTL_SEC` in [src/entra.js](../src/entra.js)).
After that the person is sent to Microsoft again, which is usually silent.

## Roll back

To go back to the previous version of the Worker, in a terminal:

1. Do section 4 steps 1 to 8 (open a terminal, get into the repo folder, check `wrangler` and set the account).
2. Type this and press **Return**:

   ```bash
   npx wrangler rollback
   ```

3. If it asks for a message, type why you are rolling back and press **Return**.
4. When it asks whether you are sure, type `y` and press **Return**. It says the previous version is now live.
5. Open `https://<host>/api/health` and check the `build` number is the earlier one.

A rollback does not undo a D1 migration. To undo the change in the code as
well, in your browser:

6. Open the merged pull request on `https://github.com/onthink/<repo>/pulls?q=is%3Amerged`.
7. Select **Revert**, then **Create pull request**.
8. Wait until it shows **All checks have passed**, then select **Merge pull request** and **Confirm merge**.
