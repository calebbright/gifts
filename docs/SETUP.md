# Setup

First-time setup and one-off jobs for the present list at
<https://gifts.brightco.au>. Everything is in the **Bright Co** Cloudflare
account (`4720a0f8c12a2eedd510a9d67c733bd3`).

The Worker, the D1 database `gift-list` and the custom domain already exist.
They were made by hand before the app moved into this repo. Section 1 lets
GitHub deploy it from now on.

Some steps happen in your web browser and some in a terminal. A terminal is
the window where you type commands. On a Mac you press **Return** after each
command; on Windows the same key is called **Enter**. Before your first
terminal step, do
[Set up your computer (once)](../CONTRIBUTING.md#set-up-your-computer-once)
if you have not already.

## 1. Turn on auto-deploy

GitHub needs a Cloudflare API token to deploy. You do all of this in your
web browser.

### 1a. Make the Cloudflare API token

1. Open [Cloudflare > My Profile > API Tokens](https://dash.cloudflare.com/profile/api-tokens). Sign in if it asks.
2. Select **Create Token**.
3. Find **Edit Cloudflare Workers** in the list and select **Use template** next to it.
4. Select the pencil next to the token name at the top and type `GitHub deploy: gifts`.
5. Under **Permissions**, select **+ Add more**.
6. Set the new row to **Account**, **D1**, **Edit**. Do not skip this: the template does not include D1, and without it every deploy stops with code `7403`.
7. Under **Account Resources**, choose **Include** and **Bright Co**.
8. Under **Zone Resources**, choose **Include**, **Specific zone** and **brightco.au**.
9. Select **Continue to summary**.
10. Check the summary lists **Bright Co** and **brightco.au**, then select **Create Token**.
11. Select **Copy** next to the token. Cloudflare shows it only once, so keep this tab open until you finish 1b.

### 1b. Add the GitHub secrets

1. In a new tab, open the repo's [Settings > Secrets and variables > Actions](https://github.com/calebbright/gifts/settings/secrets/actions). Sign in to GitHub if it asks.
2. Select **New repository secret**.
3. In **Name**, type `CLOUDFLARE_API_TOKEN`.
4. Click in **Secret** and paste the token from 1a (**Command + V** on a Mac, **Ctrl + V** on Windows).
5. Select **Add secret**.
6. You now see `CLOUDFLARE_API_TOKEN` in the **Repository secrets** list. GitHub never shows the value again.
7. Close the Cloudflare tab.

The account ID is not a secret. It is `account_id` in [wrangler.jsonc](../wrangler.jsonc).

### 1c. Add the GitHub variables

1. On the same page, select the **Variables** tab ([link](https://github.com/calebbright/gifts/settings/variables/actions)).
2. Select **New repository variable**.
3. In **Name**, type `D1_DATABASE`. In **Value**, type `gift-list`.
4. Select **Add variable**.
5. Select **New repository variable**.
6. In **Name**, type `APP_HOST`. In **Value**, type `gifts.brightco.au` (no `https://`).
7. Select **Add variable**.
8. Select **New repository variable**.
9. In **Name**, type `DEPLOY_ENABLED`. In **Value**, type `true`.
10. Select **Add variable**. You now see three variables in the list.

### 1d. Run the first deploy

1. Open the repo's [Actions](https://github.com/calebbright/gifts/actions) tab.
2. In the list on the left, select **Deploy**.
3. Select **Run workflow** (on the right). Leave **Branch** as `main`, then select the green **Run workflow** button.
4. Wait about a minute, then refresh the page. A new run appears at the top.
5. Wait until it shows a green tick. This takes two to three minutes.
6. If it shows a red cross instead, select the run, select **deploy**, then open the step with the red cross and read the error:
   - **Check the Cloudflare token** failed: it lists what the token can and cannot reach, and the steps to fix it. Follow them.
   - **Check the live build** failed: the deploy worked but the address did not show the new build in five minutes. Open <https://gifts.brightco.au/api/health> and check it again in a few minutes.
7. Open <https://gifts.brightco.au/api/health>. It shows `"ok":true` and a `"build"` number such as `261203.0`.

From now on every merge to `main` deploys itself.

## 2. Users and magic links

Users are managed in the app. Caleb is the first admin.

### Add a user

1. On your phone or computer, open your own magic link to sign in to <https://gifts.brightco.au>.
2. Select **Menu** at the bottom.
3. Select **Admin**.
4. Select **+ Add user**.
5. In **Name**, type the person's name.
6. Choose **Adult**, **Child** or **Admin**. The text under each says what they can do.
7. Select **Add and make link**.
8. Select **Copy link** or **Share**, and send it to that person only. Anyone with the link can sign in as them.

### Replace a lost or shared link

1. Do steps 1 to 3 of **Add a user**.
2. Select **Manage** next to the person.
3. Select **Make a new magic link**. The old link stops working straight away.
4. Send the new link to the person.

### If no admin can sign in

Use this only when every admin has lost their link. It makes a new link for
Caleb straight in the database.

1. Open a terminal. On a Mac: press **Command + Space**, type `Terminal`, then press **Return**. On Windows: select **Start**, type `Terminal`, then press **Enter**.
2. Type this and press **Return**. It moves you to your home folder.

   ```bash
   cd ~
   ```

3. If this is the first time you use this repo on this computer, type this and press **Return**. If it says the folder already exists, go on to step 4.

   ```bash
   gh repo clone calebbright/gifts code/gifts
   ```

4. Type this and press **Return**. It moves you into the repo folder.

   ```bash
   cd ~/code/gifts
   ```

5. Type this and press **Return**. It gets the latest version.

   ```bash
   git pull
   ```

6. Type this and press **Return**. It downloads the packages, including `wrangler`, Cloudflare's command line. Wait until it says `added` or `up to date`.

   ```bash
   npm install
   ```

7. Type this and press **Return**. It signs `wrangler` in to Cloudflare. Your browser opens: sign in, select **Allow**, then go back to the terminal. It says `Successfully logged in`.

   ```bash
   npx wrangler login
   ```

8. Type this and press **Return**. It makes a new random token and prints two lines: `LINK` (the new magic link) and `SQL` (the database command).

   ```bash
   node -e "const t=require('crypto').randomBytes(24).toString('base64url');const h=require('crypto').createHash('sha256').update(t).digest('hex');console.log('LINK https://gifts.brightco.au/l/'+t);console.log('SQL UPDATE users SET token_hash=\''+h+'\', link_created_at=datetime(\'now\'), active=1 WHERE name=\'Caleb\'')"
   ```

9. Type this, then paste everything after `SQL ` from step 8 between the double quotes, and press **Return**.

   ```bash
   npx wrangler d1 execute gift-list --remote --command "<paste here>"
   ```

10. It says `1 changes`. If it says `0 changes`, check the name in the command matches the admin's name in the app.
11. Open the `LINK` address from step 8 in your browser. You are signed in. Do not keep the link anywhere others can see it.

## 3. Keep it private

Nothing to set up. The Worker sends no-index headers on every page and
blocks known crawlers. [docs/CONFIGURATION.md](CONFIGURATION.md) has the
details, including the note about Cloudflare's managed robots.txt for the
`brightco.au` zone.

## 4. Theme images

The header, the inside of the cards and the 10 card fronts can each use your
own picture instead of the built-in drawing. Images are stored in the D1
`art` table.

| Slot | What it is | Size (pixels) |
| --- | --- | --- |
| `header` | Banner across the top of the page | 3200 x 680 |
| `inside` | Inside of the card, behind the message | 1200 x 1600 |
| `card-1` to `card-10` | Front of each card design | 1200 x 880 |

Make each image at that size, or larger with the same shape. Keep the
middle clear of anything important, because the edges can be cropped.

To load images, start a Claude Code session on this repo, upload the files
and say which slot each one is for. Claude runs
[scripts/import_art.py](../scripts/import_art.py), which crops and resizes
each image and saves it. The page shows it the next time it loads.

## Roll back

To go back to the previous version of the Worker:

1. Do steps 1 to 7 of **If no admin can sign in** above (open a terminal, get the repo, install and sign in).
2. Type this and press **Return**:

   ```bash
   npx wrangler rollback
   ```

3. If it asks for a message, type why you are rolling back and press **Return**.
4. When it asks whether you are sure, type `y` and press **Return**. It says the previous version is now live.
5. Open <https://gifts.brightco.au/api/health> and check the `build` number is the earlier one.

A rollback does not undo a D1 migration. To undo the change in the code as
well, in your browser:

6. Open the merged pull requests at <https://github.com/calebbright/gifts/pulls?q=is%3Amerged>.
7. Select the pull request to undo.
8. Select **Revert**, then **Create pull request**.
9. Wait until it shows **All checks have passed**, then select **Merge pull request** and **Confirm merge**.
