# Present list

A Christmas present list for the family at <https://gifts.brightco.au>.

We put a number on each present instead of a name tag. This app keeps the
list of numbers: who each present is **For**, who it is **From**, and the
gift card message. Several people add to the list, so it stops duplicates
and records who added or changed each present.

It runs on Cloudflare Workers with a D1 database (Cloudflare's SQLite
database), in the Bright Co Cloudflare account. Every merge to `main`
deploys itself.

## What it does

- **Presents.** Add a present and it gets the next number. Numbers are
  never reused, even after a present is removed. The same For and From
  already on the list shows a duplicate warning, and names that are nearly
  the same (for example `Jon` and `John`) show a hint. A 💌 icon marks a
  present that has a message. Tap the present to read it.
- **Open.** On Christmas Day, type a present's number. A card shows who it
  is To and From. Tap **Message** to flip the card and read the message.
  **Mark as opened** tracks what has been opened, and
  **Pick a random present** chooses one that has not been opened yet.
- **People, History and Download the list** are in the **Menu**.
- **Users and magic links.** There are no passwords. An admin adds each
  person under **Menu > Admin** and sends them their own magic link. A
  person is an **Admin**, an **Adult** or a **Child**. A child can add
  presents and change or remove their own, but never sees anyone else's
  presents, only the total count. Children never see the opening screen.
- **Kept private.** The site asks search engines and AI crawlers not to
  index it, and turns known crawlers away.

## Where things are

| Path | What it is |
| --- | --- |
| [src/worker.js](src/worker.js) | The Worker: API, magic links, rules for children, theme images |
| [src/index.html](src/index.html) | The whole page: styles, beach scene, the 10 card designs and the app |
| [migrations/](migrations/) | D1 database tables, applied in order by the Deploy workflow |
| [scripts/import_art.py](scripts/import_art.py) | Loads a theme image into the database |
| [scripts/build-number.sh](scripts/build-number.sh) | Works out the build number for a deploy |
| [scripts/check-cloudflare-token.sh](scripts/check-cloudflare-token.sh) | Checks the deploy token can reach Bright Co, the Worker and the database |
| [test/](test/) | Tests that run the real Worker against an empty local database |
| [wrangler.jsonc](wrangler.jsonc) | Worker name, address, database binding and settings |

## Read next

1. [CONTRIBUTING.md](CONTRIBUTING.md): set up your computer, run the app on
   your computer and make a change.
2. [docs/SETUP.md](docs/SETUP.md): turn on auto-deploy, add the first
   admin, load theme images and roll back.
3. [docs/CONFIGURATION.md](docs/CONFIGURATION.md): settings, database
   tables and how sign-in works.
4. [CHANGELOG.md](CHANGELOG.md): what changed in each build.
5. [CLAUDE.md](CLAUDE.md): the rules Claude follows in this repo.
