# Contributing

Anyone at TTA, or any Claude session, should be able to pick this project up
from the repo alone. The docs are part of the product: a change is not done
until the docs say so.

Every set of steps here starts at opening a terminal. A terminal is the
window where you type commands. On a Mac you press **Return** after each
command; on Windows the same key is called **Enter**.

## Set up your computer (once)

Do this once on each computer you use. It installs the tools every TTA repo
needs: git (keeps track of changes), the GitHub command line `gh` (signs you
in to GitHub and copies repos down) and Node.js (runs this app and its
tools). Skip to step 3 of **Sign in to GitHub** if `gh --version`,
`git --version` and `node --version` already work (see **Check the tools**
below).

### On a Mac

1. Press **Command + Space**, type `Terminal`, then press **Return**. A
   window opens with a line waiting for you to type.
2. Copy this command from <https://brew.sh> (it is the same as below), paste
   it into the terminal, then press **Return**. It installs Homebrew, which
   installs the other tools.

   ```bash
   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
   ```

3. When it asks for **Password**, type your Mac password and press
   **Return**. Nothing shows while you type. That is normal.
4. When it says **Press RETURN to continue**, press **Return**.
5. Wait until it prints **Installation successful!** and a heading
   **Next steps**. This can take several minutes.
6. Under **Next steps** it lists commands that start with `echo` or `eval`.
   Copy the first one, paste it into the terminal and press **Return**. Do
   the same for each of the others, one at a time.
7. Type this and press **Return**:

   ```bash
   brew install git gh node
   ```

8. Wait until the prompt comes back. The last lines name the tools it
   installed. If it says `brew: command not found`, go back to step 6.
9. Go to **Sign in to GitHub** below.

### On Windows

1. Select **Start**, type `Terminal`, then press **Enter**. A window opens
   with a line waiting for you to type.
2. Type this and press **Enter**. It installs git.

   ```powershell
   winget install --id Git.Git -e
   ```

3. If it asks **Do you agree to all the source agreements terms?**, type
   `Y` and press **Enter**. If Windows asks whether to allow the app to
   make changes, select **Yes**.
4. Wait until it says **Successfully installed**.
5. Type this and press **Enter**. It installs the GitHub command line.

   ```powershell
   winget install --id GitHub.cli -e
   ```

6. Wait until it says **Successfully installed**.
7. Type this and press **Enter**. It installs Node.js.

   ```powershell
   winget install --id OpenJS.NodeJS.LTS -e
   ```

8. Wait until it says **Successfully installed**.
9. Close the Terminal window, then open it again (step 1). The new tools only
   work in a new window.
10. Go to **Sign in to GitHub** below.

### Sign in to GitHub

1. In the terminal, type this and press **Return**:

   ```bash
   gh auth login
   ```

2. It asks **Where do you use GitHub?** Use the up and down arrow keys to
   pick **GitHub.com**, then press **Return**.
3. It asks for your **preferred protocol for Git operations**. Pick
   **HTTPS** and press **Return**.
4. It asks **Authenticate Git with your GitHub credentials?** Type `Y` and
   press **Return**.
5. It asks **How would you like to authenticate GitHub CLI?** Pick
   **Login with a web browser** and press **Return**.
6. It shows **First copy your one-time code:** and an eight character code
   such as `ABCD-1234`. Select the code with your mouse and copy it
   (**Command + C** on a Mac, **Ctrl + C** on Windows; in Windows Terminal,
   selecting the text copies it).
7. Press **Return**. Your browser opens <https://github.com/login/device>.
   If it does not, open that address yourself.
8. Sign in to GitHub if it asks.
9. Paste the code into the boxes and select **Continue**.
10. If the page lists **onthink** under **Organization access** with a
    **Grant** button, select **Grant**.
11. Select **Authorize github**.
12. Go back to the terminal. It says **Logged in as** and your GitHub name.
    If it says the code expired, go back to step 1.

### Check the tools

1. In the terminal, type each of these and press **Return** after each one:

   ```bash
   gh --version
   ```

   ```bash
   git --version
   ```

   ```bash
   node --version
   ```

2. Check what each one prints:
   - `gh version 2.` and more numbers.
   - `git version 2.` and more numbers.
   - `v22` or a higher number, such as `v24.11.0`.
3. If one says `command not found` (Mac) or `is not recognized` (Windows),
   close the terminal, open it again and repeat step 1. If it still fails,
   do the install steps for that tool again.

### Tell git who you are

git puts your name and email on every change you save. It refuses to save a
change until you set them.

1. In the terminal, type this with your own name inside the quotes, and press
   **Return**:

   ```bash
   git config --global user.name "Your Name"
   ```

2. Type this with your own TTA email inside the quotes, and press **Return**:

   ```bash
   git config --global user.email "you@thinktechnology.com.au"
   ```

3. Type this and press **Return** to check:

   ```bash
   git config --global --list
   ```

   It shows `user.name=` and `user.email=` with what you typed.

## Get the repo and run it on your computer

1. Open a terminal. On a Mac: press **Command + Space**, type `Terminal`,
   then press **Return**. On Windows: select **Start**, type `Terminal`,
   then press **Enter**.
2. Type this and press **Return**. It moves you to your home folder.

   ```bash
   cd ~
   ```

3. If this is the first time you use this repo on this computer, type this
   and press **Return**. It copies the repo into a folder called
   `code/<repo>`.

   ```bash
   gh repo clone onthink/<repo> code/<repo>
   ```

   You see `Cloning into 'code/<repo>'...`, then the prompt again. If it
   says `command not found` or `is not recognized`, do
   [Set up your computer (once)](#set-up-your-computer-once) first. If it
   says the folder already exists, you have it already: go on to step 4.
4. Type this and press **Return**. It moves you into the repo folder.

   ```bash
   cd ~/code/<repo>
   ```

5. Type this and press **Return**. It gets the latest version of the repo.

   ```bash
   git pull
   ```

   You see `Already up to date.` or a list of changed files.
6. Type this and press **Return**. It downloads the packages the app needs.

   ```bash
   npm install
   ```

   Wait until it says `added` (or `up to date`) and a number of packages.
7. Type this and press **Return**. It makes your own copy of the local
   settings file, [.dev.vars.example](.dev.vars.example), called
   `.dev.vars`.

   ```bash
   cp .dev.vars.example .dev.vars
   ```

8. Make a settings key. Type this and press **Return**:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

   It prints one line of random letters and numbers. Copy it.
9. Open `.dev.vars` in a text editor. On a Mac, type `open -e .dev.vars` and
   press **Return**: it opens in TextEdit. On Windows, type
   `notepad .dev.vars` and press **Enter**: it opens in Notepad.
10. Find the line `SETTINGS_KEY=`, click at the end of it and paste the key,
    so it reads `SETTINGS_KEY=` and then the key with no space.
11. Save the file (**Command + S** on a Mac, **Ctrl + S** on Windows) and
    close the editor.
12. Back in the terminal, type this and press **Return**. It starts the app
    on your computer.

    ```bash
    npm run dev
    ```

13. Wait until it prints `Ready on http://localhost:8787`. Open
    <http://localhost:8787> in your browser. You see the app's home page
    with the build at the bottom. `/admin` and `/api` answer
    **Sign in required.** on your computer, because there is no Cloudflare
    Access in front of it.
14. To stop the app, click in the terminal and press **Ctrl + C** (on a Mac
    as well).

## Make a change

1. Open a terminal and go into the repo folder, as in steps 1 to 5 of
   **Get the repo and run it on your computer** above.
2. Type this and press **Return**. It gets the latest `main` from GitHub.

   ```bash
   git fetch origin main
   ```

3. Type this, with a short name for your change in place of `<topic>` (for
   example `fix-health-check`), and press **Return**. It starts a branch, a
   separate line of work, from the latest `main`.

   ```bash
   git checkout -b <topic> origin/main
   ```

   It says `Switched to a new branch`.
4. Make the change. Staff routes go under `/api` or `/admin` so the Access
   check covers them. Never loosen the member rule in
   [src/member.js](src/member.js): only TTA tenant members sign in, and the
   Entra claims are required. Secrets only pass through Worker secrets or
   the encrypted settings table.
5. Document it in the same change (see [CLAUDE.md](CLAUDE.md) "Document
   every change"):
   - a [CHANGELOG.md](CHANGELOG.md) section for the build: what, why,
     operator actions (with full steps, or a link to the doc section that has
     them)
   - [docs/CONFIGURATION.md](docs/CONFIGURATION.md) if vars, secrets,
     bindings, schema, integrations or Access changed
   - [docs/SETUP.md](docs/SETUP.md) if first-time setup changed
6. Type this and press **Return**. It runs the tests.

   ```bash
   npm test
   ```

   The last lines say `# fail 0`. If a number other than 0 follows `fail`,
   read the lines marked `not ok` above it and fix the change.
7. Type this and press **Return**. It checks the Worker builds.

   ```bash
   npx wrangler deploy --dry-run --outdir dist
   ```

   The last line says `--dry-run: exiting now.` If it shows an error
   instead, fix what it names.
8. If you added a migration, type this and press **Return**:

   ```bash
   npm run migrate:local
   ```

   It lists the migration and says it was applied.
9. Type this and press **Return**. It shows the files you changed.

   ```bash
   git status
   ```

10. Type this and press **Return**. It adds every changed file to the next
    commit.

    ```bash
    git add -A
    ```

11. Type this, with one line saying what the change does in place of the
    text in quotes, and press **Return**. It saves the change as a commit.

    ```bash
    git commit -m "Health check: report the database state"
    ```

12. Type this, with your branch name in place of `<topic>`, and press
    **Return**. It sends the branch to GitHub.

    ```bash
    git push -u origin <topic>
    ```

13. Type this and press **Return**. It opens a pull request (a request to
    merge your branch into `main`), ready for review, not a draft.

    ```bash
    gh pr create --fill --base main
    ```

    It prints the pull request's address. Open it in your browser.
14. Wait until the checks on the pull request show a green tick and
    **All checks have passed**. If one shows a red cross, select
    **Details** next to it, read what failed, fix it, then repeat steps 6
    to 12.
15. Select the arrow next to **Merge pull request**, choose
    **Create a merge commit**, then select **Merge pull request** and
    **Confirm merge**. The Deploy workflow puts `main` live within about two
    minutes.

## Database changes

Add `migrations/0NNN_<what>.sql`. Never edit a shipped migration. The Deploy
workflow applies migrations before the new code goes live, so each one must
work with the code that is live now.

## Conventions

- Australian English, short sentences, plain words, no em-dashes.
- Accent bars are straight with square ends.
- Never commit secrets or `.dev.vars`. Docs name where a secret lives, never
  its value.
- Steps for people follow [CLAUDE.md](CLAUDE.md) "Instructions for people":
  every action spelled out, from opening a terminal to checking the result.
