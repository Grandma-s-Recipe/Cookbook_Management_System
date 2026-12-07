# Forkful Admin Guide

Version 1.0 · 6 December 2026 · Team Grandma’s Recipe (CS445)

This guide is for Forkful’s System Admin: whoever manages accounts, looks after the catalog, and keeps the site running. It covers the admin pages, the recipe catalog, the recipe parser and OCR settings (SRS §2.7), and the routine jobs: backups, cleanup, and the free plans’ limits.

Live site: <https://forkful-recipe-manager.vercel.app> · Code: <https://github.com/Grandma-s-Recipe/Cookbook_Management_System> · Setup and environment variables: `README.md`.

## Contents

1. Becoming an admin
2. Accounts
3. Storage and settings
4. Catalog curation
5. Importing a recipe by URL
6. The recipe parser
7. OCR (scanning) settings
8. The starting catalog
9. Running the site
10. Backups and restoring
11. Troubleshooting

---

## 1. Becoming an admin

Admin pages are under **/admin**, linked as **Admin** next to your username in the header. Every admin page checks the role on each request; anyone else gets “Page not found” (REQ-9.6).

**The first admin** has to be made by hand, because there’s no admin yet to promote anyone. In the Neon console, open the **main** branch’s SQL Editor and run, with the account’s username:

```sql
update app.users set role = 'admin' where username = 'their_username';
```

After that, admins promote others on the admin console with **Make admin**. Keep at least two admins, so one can always help the other.

---

## 2. Accounts

The **Admin console** (`/admin`) lists every account: username, email, role (Admin or Home cook), status, number of recipes, and the day it joined (REQ-6.1). Use **Search** to find accounts by username or email, and **Show all** to clear it. “(full)” means the account has reached the recipe limit.

**Statuses:** *Active*; *Not verified* (signed up but never clicked the email link; deleted automatically after 7 days); *Disabled*.

**Actions** in each row (never on your own account, marked “You”):

| Action | What it does |
| --- | --- |
| **Disable…** | After a confirmation page, the account can’t log in and is logged out everywhere. Its recipes are kept (REQ-6.2). |
| **Re-enable** | Lets a disabled account log in again. |
| **Make admin** / **Make home cook** | Changes the role at once. |
| **Delete…** | After a confirmation page showing its recipe count, deletes the account and everything it owns: recipes, tags, sessions, and its photos (REQ-6.3). This can’t be undone, except from a backup within 7 days. |

Admins can’t see users’ recipes: row-level security in the database allows each person only their own, and the console gets recipe counts from a function that returns numbers only.

**Common requests**

- *“Please delete my account.”* Users can do it themselves on their Profile (**Delete my account…**). Point them there; delete it for them only if they can’t log in and you’re sure the request is genuine.
- *An account that seems to belong to a child under 13:* delete it (BR-4, privacy policy).
- *Abuse or misuse:* disable first; delete if it continues.
- *Lab and test accounts:* delete them before a release. Test accounts made by the automated tests only ever exist on the Neon **test** branch.

---

## 3. Storage and settings

### Storage (REQ-6.4, NFR-8)

The console shows:

- **Database:** read live from Neon, against the free plan’s 0.5 GB.
- **Photos:** measured only when you click **Measure photo storage now** (each measurement uses Vercel Blob operations), against the free 1 GB. The date of the last measurement is shown.

Both turn into a warning at the storage warning level (80% by default). The targets in NFR-8 are 400 MB for the database and 800 MB for photos. For scale: 20,000 catalog recipes made the database about 59 MB (`docs/performance.md`).

If photos approach the limit: ask users with many photos to remove unneeded ones, or lower the recipe limit for new recipes. If the database approaches it: remove unused catalog recipes and test data.

### Settings (NFR-29)

| Setting | Default | Meaning |
| --- | --- | --- |
| Recipe limit per account | 100 | BR-10. Accounts already over a lowered limit keep their recipes but can’t add more. |
| Warn users at this many recipes | 90 | REQ-10.6. The warning shows in the Library. |
| Storage warning level (%) | 80 | REQ-6.4. When the console warns about storage. |

Changes apply at once, with no redeploy. The values live in the `app.settings` table.

---

## 4. Catalog curation

**Catalog curation** (`/admin/catalog`) is where catalog recipes are fixed and removed (UC-11). All catalog changes go through the `catalog_writer` database role, which only admin code uses (BR-7, NFR-18); users can never change catalog recipes (BR-1).

### What it lists (REQ-11.1)

- **Find a catalog recipe:** search titles, including removed recipes.
- **Failed imports:** each import by URL that failed, with its address, the error, when, and who tried. **Dismiss** one once you’ve dealt with it.
- **Recipes that need a look:** recipes marked *Failed*, recipes flagged with a note, recipes missing ingredients or steps, recipes with ingredient lines the parser couldn’t split, and recipes with a photo but no photo credit.

### Editing a recipe (REQ-11.2)

Open a recipe from the lists to edit every field with the same form users have, plus:

- **Source site** and **Source address:** shown on the recipe with a link (BR-8). Team-written recipes use the site “Forkful Team” and an address of the form `forkful-team:<name>`.
- **Status:** *Active* (in search) or *Failed* (hidden, listed for fixing).
- **Photo credit:** required whenever the recipe has a photo. Catalog photos must be the team’s own or freely licensed, never copied from the source site (BR-12, REQ-12.7). Write who took it and the license, for example “Photo: J. Smith, team member” or “Photo: name, CC BY 4.0, link”.
- **Flag note:** a reminder that puts the recipe on the “needs a look” list. Clear it when done.

If another admin saved the same recipe after you opened it, your save is refused; reload, and make your change again.

Users’ saved copies are never changed by edits; their copy shows **Original updated**.

### Removing and restoring (REQ-11.3)

**Remove** asks for confirmation and says how many people have saved a copy. A removed recipe leaves search and its page shows “not found”, but saved copies stay and show **Original no longer available** (BR-6). To bring one back, open it from **Find a catalog recipe** and click **Restore to the catalog**.

**Removal requests from source sites** must be handled within 5 business days (SRS §6.4): find the recipe by title, remove it, and reply to the request.

**The contact inbox** is **forkful.app@outlook.com** (also the sender of Forkful’s emails, `EMAIL_FROM`). The help page sends questions, account problems, data requests, and removal requests there, so check it at least every few days, and make sure more than one team member can sign in to it. Bug reports may also arrive as GitHub issues.

---

## 5. Importing a recipe by URL

**Import a recipe by URL** (`/admin/import`, UC-12) adds a recipe from a public web page.

1. Paste the recipe page’s address into **Recipe page address** and click **Read the page**.
2. Forkful fetches that one page as **ForkfulBot** and reads its schema.org Recipe data.
3. Check the **preview**: title, description, times, servings, ingredients (lines it couldn’t split say “kept as written”), and steps.
4. Read the site’s terms of use. If they allow it, tick **I checked this site’s terms of use…** and click **Add to the catalog** (REQ-12.4). Otherwise, **Discard this preview**.
5. The recipe is in search at once (REQ-12.5), with the site’s name and a link to the page. It has a placeholder image; add a photo you own or that’s freely licensed (with its credit) from **Edit it or add a photo**.

An address that’s already in the catalog opens the existing recipe instead (REQ-12.3). Every attempt is recorded under **Recent imports**, and failures also appear in curation.

### What ForkfulBot does

- User agent: `ForkfulBot/1.0 (Forkful recipe import, one page at a time; +https://forkful-recipe-manager.vercel.app/help)`. The help page explains it to site owners (`/help#forkfulbot`).
- It follows `robots.txt` for ForkfulBot (and `*`), and stops at pages marked `noai` (BR-3).
- One page per import; it never follows links or copies photos.
- Limits: 10 seconds per request, pages up to 3 MB, at most 4 redirects, and only public addresses (never private or local networks, checked after every redirect).

### Import errors

| Message | What to do |
| --- | --- |
| The page has no schema.org Recipe markup… | The site doesn’t publish recipe data. Enter the recipe by hand only if its terms allow, or choose another site. |
| The site’s robots.txt doesn’t allow automated reading… / The page asks not to be reused (“noai”) | The site has said no. Don’t import it. |
| The page wasn’t found (HTTP 404) | Check the address. |
| The site returned an error / HTTP 403 | Many large recipe sites block automated visits. Try again later, or use a site that allows it. |
| The robots.txt couldn’t be checked… | The site had a problem; try later. |
| The page is too large to read (over 3 MB) / redirects too many times / isn’t a web page | The address isn’t a normal recipe page. |
| The address leads to a private or local computer | Only public web pages can be imported. |
| Something went wrong reading the page | Try again; if it keeps happening, check the Vercel logs (section 11). |

---

## 6. The recipe parser

One parser turns recipe text into fields, for both scans (UC-4) and imports (UC-12). It’s in `src/lib/ocr/parse.ts`, with units in `src/lib/recipes/ingredients.ts`.

### Ingredient lines (REQ-4.13, REQ-12.8)

Each line is split into **amount**, **unit**, **ingredient**, and **note**:

- Amounts: whole numbers, decimals, fractions (`1/2`, `1 1/2`, `½`), and ranges (`2-3`, `2–3`, `2 to 3`, `2 or 3`), which fill the amount and the **To** field.
- Units: the unit words below, in any case and singular or plural.
- Notes: text after a comma or in brackets (“onion, finely chopped”).
- Common OCR slips are allowed for: bullets read as letters, `l` or `I` read in place of `1`, unicode fractions.
- A line that can’t be split is kept exactly as written, with no amount or unit, and shows “kept as written”. Catalog recipes with such lines appear under “needs a look”.

**Units the site knows** (REQ-3.9; only volume and weight convert between US and metric, REQ-1.16):

| Kind | Units |
| --- | --- |
| US volume | tsp, tbsp, fl oz, cup, pint, quart, gallon |
| Metric volume | ml, l |
| Weight | oz, lb, g, kg |
| Never converted | pinch, dash, clove, can, package, slice, stick, bunch, sprig |

The words the parser accepts for each unit (“teaspoons”, “tbs”, “c”, “grams”, …) are in `UNIT_WORDS` in `parse.ts`. To accept another spelling, add it there; to add a new unit, add it to `UNITS` in `ingredients.ts` too (and to its conversion in `src/lib/units.ts` if it’s a volume or weight). Then run `npx jest tests/ocr.test.ts tests/ingredients.test.ts tests/units.test.ts`.

### Whole recipes (scans)

- **Sections** start at headings: “Ingredients”, “You’ll need”, “Shopping list” for ingredients; “Directions”, “Instructions”, “Method”, “Steps”, “Preparation”, “Procedure”, “How to make it” for steps. Without headings, lines that start with an amount count as ingredients.
- **Steps** are split at their numbers (“1.”, “2)”, “Step 3:”); without numbers, at the end of each sentence or paragraph.
- **Title:** the first line above the ingredients that looks like a title.
- **Servings, prep, and cook time** are read from lines like “Serves 4”, “Prep: 15 min”, “Cook time 1 hr 10 min”.
- One scan fills one recipe; if a page holds several, the page says so.

### Imports

Imports read the page’s schema.org Recipe JSON-LD (`src/lib/import/recipe.ts`): name, description, cuisine, categories and keywords (as tags), yield, prep and cook times, ingredients, and instructions. Ingredient lines then go through the same parser. HTML is stripped, and long text is cut to the form’s limits.

---

## 7. OCR (scanning) settings

Scanning (`/recipe/new/scan`, UC-4) runs entirely in the user’s browser; scans are never uploaded (REQ-4.9). The settings are constants in the code:

| Setting | Value | Where |
| --- | --- | --- |
| Accepted files | JPG, PNG, PDF; checked by content (NFR-16) | `src/lib/ocr/file.ts` |
| Largest file | 10 MB (`MAX_SCAN_BYTES`) | `src/lib/ocr/file.ts` |
| PDF pages read | first 5 (`MAX_PDF_PAGES`) | `src/lib/ocr/file.ts` |
| PDF rendering | 300 DPI, at most 4,000 px on the longer side | `src/lib/ocr/browser.ts` |
| Time limit | 30 seconds (`OCR_TIMEOUT_MS`), then Try again / Type it in (REQ-4.7) | `src/lib/ocr/browser.ts` |
| OCR engine | Tesseract.js, English (`eng`) | `src/lib/ocr/browser.ts` |
| Page layout mode | `PSM.SINGLE_COLUMN` (mode 4): keeps numbered steps in order | `src/lib/ocr/browser.ts` |

Tesseract.js and the PDF.js worker are downloaded from jsDelivr when a scan starts, in the versions installed in `package.json`; the first scan also downloads about 10 MB of English language data, which the browser then keeps.

**Accuracy check (NFR-20, NFR-2):** `tests/fixtures/ocr/` holds five of our seed recipes, printed and scanned at 300 DPI, with the exact printed text (see its `README.md`). `npx jest tests/ocr-accuracy.test.ts` runs Tesseract.js on each scan and checks at least 90% character accuracy and the reading time. Run it after changing any OCR setting or upgrading Tesseract.js. (`tests/ocr.test.ts` separately checks that real, imperfect OCR output splits into the right recipe.)

**Changing settings:** a different page layout mode can help other kinds of pages (for example `PSM.AUTO` for multi-column layouts), but it was chosen because it kept steps in order on our test set; re-run the accuracy test after any change. Adding another language needs its language code in `createWorker` and makes the first download larger.

---

## 8. The starting catalog

The starting recipes are in `db/seed.json`, written by the team (decision 17). Each has a `slug`, title, description, cuisine, tags, servings, prep and cook minutes, ingredients, and steps; it’s stored with the source “Forkful Team” and the address `forkful-team:<slug>`.

```powershell
npm run db:seed
```

checks the whole file first and loads nothing if any recipe is invalid, then adds only recipes that aren’t in the catalog yet, so it’s safe to run again. It uses `DATABASE_URL_CATALOG_WRITE` from `.env.local`.

---

## 9. Running the site

**Hosting:** Vercel (Hobby plan) deploys `main` automatically on every push. **Redeploy** in Vercel rebuilds what’s on GitHub, not local changes. A new environment variable needs a new deployment.

**Environment variables:** listed in `README.md` → Environment variables. Two need care:

- `SESSION_SECRET`: changing it logs everyone out and cancels every unused email link.
- `DATABASE_URL_CATALOG_WRITE`: needed on Vercel for curation and import.

**Daily cleanup:** a Vercel schedule (`vercel.json`, about 4 AM Central) calls `/api/cron/cleanup-unverified` with `CRON_SECRET`. It deletes accounts never verified within 7 days, ended sessions, and old email links. Its result is in Vercel → Logs.

**Database changes:** run `db/schema.sql` in the Neon SQL Editor on the **test** branch first and run the tests, then on **main**, then push the code. The schema file is safe to run again.

**Free plan limits to keep in mind:**

| Service | Limit | Where to check |
| --- | --- | --- |
| Neon | 0.5 GB of data | Admin console, Neon dashboard |
| Vercel Blob | 1 GB of photos; about 1,000 uploads a month | Admin console, Vercel → Storage |
| Brevo | 300 emails a day | Brevo dashboard |
| GitHub Actions | Scheduled workflows pause after 60 days without repository activity | Actions tab |

---

## 10. Backups and restoring

**Nightly backups** (`.github/workflows/backup.yml`, about 2 AM Central) dump the whole database, encrypt it with AES-256 using the `BACKUP_PASSPHRASE` secret, and keep it as a workflow artifact for 7 days, so the last 7 nights are always available (NFR-12, REQ-7.6). Neon’s own restore also covers the last 6 hours.

**Check backups** every week or two: GitHub → **Actions** → **Nightly backup** should show a green run for each night. If the runs stopped, re-enable the workflow there (GitHub pauses it after 60 days without activity). You can also run it by hand with **Run workflow**.

**Restoring** (full steps in `README.md` → Backups):

1. Download the backup from the run’s **Artifacts** and unzip it.
2. Decrypt it: `gpg --decrypt --output forkful.dump forkful-YYYY-MM-DD.dump.gpg` (asks for the passphrase).
3. In Neon, create a **new branch** and restore into it with its direct owner connection string: `pg_restore --no-owner --clean --if-exists -d "<connection string>" forkful.dump`.
4. Check the data on the new branch. Only then point the site at it, or copy back what was lost.

**Restore test** (once a term, and before each release): run **Actions → Restore test → Run workflow** (`.github/workflows/restore-test.yml`). It downloads the newest backup, decrypts it, restores it into the Neon branch `restore-test`, and prints the number of accounts, user recipes, and catalog recipes, with the newest dates. Compare them with the admin console. It skips two entries that can never be restored on Neon (default privileges for Neon’s internal `cloud_admin` role); if it reports any other error, the counts show whether the data came back. The first test, on 6 December 2026, restored 1 account, 5 user recipes, and 109 catalog recipes. One-time setup: create the `restore-test` branch from `main` in Neon, and add its **direct** owner connection string as the repository secret `DATABASE_URL_RESTORE_TEST`.

Without the passphrase, backups can’t be opened: keep it in a password manager that more than one team member can reach.

---

## 11. Troubleshooting

| Problem | Likely cause and fix |
| --- | --- |
| A page says “This page couldn’t be loaded” | Usually the database didn’t respond in time (Neon wakes from sleep). Try again; if it persists, check Neon’s status and Vercel → Logs. The page shows an error code to search for in the logs. |
| Users don’t get emails | Check Brevo → Transactional → Logs and the daily limit; ask users to check spam. |
| Saving a recipe with a photo fails | `BLOB_READ_WRITE_TOKEN` missing on Vercel, or Blob storage full. |
| Curation or import pages fail | `DATABASE_URL_CATALOG_WRITE` missing on Vercel, or `db/schema.sql` not run on main after a change. |
| Everyone was logged out | `SESSION_SECRET` changed. |
| No backup last night | See section 10: re-enable the workflow, check the two secrets. |
| A user can’t log in | Check the account’s status on the console (Disabled? Not verified?). They can reset their password from the login page. |
