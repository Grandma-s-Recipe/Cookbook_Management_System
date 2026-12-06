# Forkful technical decisions

The main technical choices for Forkful, why we made them, and what we rejected. Most come from SRS §6.1 and §6.5. Add new decisions as numbered sections, with the date.

Every choice is limited by two constraints. **Everything has to run at $0 with no credit card**, and **it has to keep running after the class ends**, so we can't rely on student credits or trials that expire.

---

## 1. Hosting: Vercel Hobby plan

- **Choice:** a Next.js (TypeScript) app on Vercel's free Hobby plan. The API, recipe import, and daily cleanup all run as serverless functions.
- **Why:** no card needed, and it can't bill us; usage pauses at the limit instead. It's always on, deploys straight from GitHub, and has no end date.
- **Limits:** personal, non-commercial use only (BR-11). Scheduled jobs are limited on the free plan. Only a few hours of active CPU a month, which is part of why OCR runs in the browser (decision 5).
- **Rejected:** spare laptop + Tailscale Funnel (our best backup plan, but uptime and backups depend on one home machine); Azure for Students (the credit ends); Oracle Cloud and Google Cloud free servers (need a card); Render (its free database expires after 30 days); Netlify (the site pauses when credits run out); Supabase (free projects pause after a week without activity). See SRS §6.5 for the full comparison.

## 2. Database: PostgreSQL 18 on Neon's free plan

- **Choice:** one Neon PostgreSQL 18 database.
- **Why:** the data is relational. Users own recipes, saved copies point back to catalog rows, and tags are many-to-many. Transactions keep "save a copy" and account deletion all-or-nothing. Row-level security gives a second check that users reach only their own rows (NFR-13). Free, with no card, 0.5 GB of storage and a 6-hour instant restore.
- **Limits:** compute sleeps after 5 minutes idle, so the first request after a quiet period is slower. Keep the database under 400 MB (NFR-8).
- **Rejected:** MongoDB (harder ownership links, joins, and cascading deletes; no row-level security); MySQL 8 (no row-level security, weaker full-text ranking); SQLite (one writer at a time and no roles, so it's only fine for local testing).

## 3. Schema layout: one database, two schemas

- **Choice:** a `catalog` schema for public recipes and an `app` schema for users, saved copies, and private recipes.
- **Database roles:**
  - The Catalog Service connects with a **read-only** role (NFR-18).
  - Only recipe import and curation use the role that can **write** to `catalog`.
  - The rest of the app uses the `app` role.
- **Why:** it keeps the catalog safe from user actions (BR-1, BR-7) without a second database or service.
- **Rejected:** separate database servers or an external catalog API (more cost and setup, with no benefit at this size).

## 4. Saved copies: full independent records

- **Choice:** saving a copy writes a full new row in `app.recipe`, with `source_catalog_id` and `source_hash` pointing back to the original.
- **Why:**
  - Edits never touch the catalog (BR-1).
  - Copies survive when the original changes or is removed (BR-6).
  - "Modified" and "Original updated" come from comparing hashes (REQ-2.3, REQ-2.6).
- **Rejected:** override records that store only the changed fields. Every read would have to merge the original with the overrides, which breaks when the original changes or disappears.

## 5. OCR: Tesseract.js in the browser

- **Choice:** Tesseract.js runs on the user's device. PDF.js first turns up to 5 PDF pages into images. Scans are never uploaded (REQ-4.9).
- **Why:** free and open source, uses no server CPU, and private recipe images never leave the device.
- **Limits:** speed depends on the user's device. Tesseract reads printed text well but is weak on handwriting, so handwritten scans need more correction on the review screen. NFR-20 (90% accuracy) applies only to printed 300-DPI scans.
- **Rejected:** Tesseract on a server (needs an always-on machine); cloud OCR such as Google Cloud Vision or AWS Textract (charges per page, needs a card, and sends private images to a third party).

## 6. Search: PostgreSQL full-text search

- **Choice:** a `tsvector` column with a GIN index for ranked search, plus the `pg_trgm` extension for typo-tolerant title matches.
- **Why:** a catalog of 10,000 to 20,000 recipes is small enough for the database's own search to meet NFR-1 and NFR-7, with no extra service to keep in sync.
- **Rejected:** Elasticsearch or OpenSearch (another server to run and sync). Revisit only if the catalog grows well past 100,000 recipes.

## 7. Photos: Vercel Blob, compressed in the browser

- **Choice:** one photo per recipe, compressed to WebP in the browser before upload: a display version (at most 1,200 px and 100 KB) and a thumbnail (at most 400 px and 20 KB). Both are stored in Vercel Blob.
- **Why:** about 6,500 recipe photos fit in the free 1 GB, and lists load quickly because they only fetch thumbnails (NFR-3).
- **Rejected:** photos in the database (would fill Neon's 0.5 GB quickly); full-size photos (a few hundred would fill the free limit); Cloudflare R2 (more space, but another account and service).

## 8. Email: Resend (replaced by Brevo, see decision 16)

- **Choice:** Resend's free plan, sending through its HTTPS API.
- **Why:** sends verification and password-reset emails free, up to 3,000 a month and 100 a day.
- **Rejected:** running our own mail server (mail from a new server is often marked as spam, and free hosts block mail ports).

## 9. Catalog growth: seed file plus import by URL

- **Choice:** launch with a seed file of 100 to 500 recipes (`db/seed.json`). After that, the System Admin imports one recipe page at a time by URL, reading its schema.org Recipe markup.
- **Why:** needs no background server, avoids crawling sites against their terms (BR-3), and fits Vercel's free plan.
- **Photos:** never copied from source sites (BR-12, REQ-12.7). Imported recipes show a placeholder until we add a photo we own or that is freely licensed.
- **Rejected:** a scheduled crawler (needs an always-on server and raises rate-limit and terms-of-service risks).

## 10. Backups: nightly pg_dump with GitHub Actions

- **Choice:** a free scheduled workflow (`backup.yml`) runs `pg_dump` at about 2:00 AM Central, encrypts the dump (NFR-12), and keeps the last 7. Neon's 6-hour instant restore covers anything more recent.
- **Why:** meets the recovery targets in NFR-26 (lose at most 24 hours of data, back up within 4 hours) at $0. Neon's restore window alone covers only 6 hours.
- **Watch out:** GitHub pauses scheduled workflows after 60 days without repo activity, so after the class we need to check that backups are still running.
- **Rejected:** a paid Neon plan with a longer restore window.

## 11. Scheduled cleanup: one daily Vercel Schedule

- **Choice:** a Vercel Schedule named `cleanup-unverified` in `vercel.json` calls `/api/cron/cleanup-unverified` every day at about 4 AM Central (`timezone: America/Chicago`, `requestMethod: GET`). It deletes accounts never verified after 7 days (REQ-8.8), plus expired sessions and old email links. Vercel sends `Authorization: Bearer <CRON_SECRET>`, and the route rejects anything else.
- **Why:** a daily run is all this job needs. Vercel replaced Cron Jobs with Schedules (2026-11-17), which add time zones, run history, and a Run button in the dashboard. On the Hobby plan a schedule starts within a 15-minute window.
- **Rejected:** a separate scheduler service.

## 12. Usage limits stored in the database

- **Choice:** the 100-recipe cap and the 80% storage warning level are stored as rows in a settings table, not as constants in the code.
- **Why:** NFR-29 says they must change without redeploying. Changing an environment variable on Vercel needs a redeploy, so environment variables wouldn't work.

## 13. Passwords and sessions

- **Choice:**
  - Passwords are hashed with Argon2id (NFR-14).
  - Sessions are rows in a `session` table and end after 30 minutes idle (NFR-15).
  - Verification and reset links use single-use tokens. Only a hash of each token is stored (`auth_token`).
- **Why:** matches the data model in SRS §6.2 and keeps everything in one database, with no extra auth service.

## 14. Testing: Jest

- **Choice:** Jest, configured with `next/jest` so it handles TypeScript, path aliases, and `.env` the same way the app does. Tests live in `tests/`.
- **Why:** works well with Next.js and covers the 70% coverage target on service code (NFR-28).

## 15. Scope: core features only in v1.0

- **Choice:** v1.0 builds the 13 features in SRS §4. Everything else waits in SRS Appendix E: Trash, favorites, collections, a Content Curator role, account lockout, an audit log, data export, revert, a crawler, a paid tier, handwriting OCR, and volume-to-weight conversion.
- **Why:** keeps the build to one web app, one database, and one photo store, which all fit free plans and leave time to test the core.

## 16. 2026-11-15: Email switched from Resend to Brevo

- **Choice:** Brevo's free plan, called through its HTTPS API (`src/lib/email.ts`). We verify one sender address in Brevo; no domain is needed.
- **Why:** without a verified domain, Resend only delivers to the account owner's own address, and a domain costs money every year. Brevo's free plan sends 300 emails a day to anyone, with no card and no end date, and only asks us to confirm the "from" address.
- **Trade-offs:** free emails include a small "Sent with Brevo" footer. Mail sent from a personal address (such as Gmail) through another service is more likely to land in spam, so the site tells users to check their spam folder. If we ever buy a domain, verify it in Brevo and change `EMAIL_FROM`; no code changes.
- **Local development:** if `BREVO_API_KEY` isn't set, emails are printed in the terminal instead of sent, so the sign-up flow can be tested without an inbox.
- **Rejected:** Resend (domain needed to reach other users); Mailjet (needs domain verification); Gmail SMTP with an app password (ties the site to one person's Google account, and SMTP is awkward from serverless functions).
- **SRS:** §2.8, §3.3, §6.1, and §6.5 still say Resend. Update them in the next SRS revision.

## 17. 2026-11-15: The starting catalog is written by the team

- **Choice:** `db/seed.json` holds recipes the team writes in our own words. They show "Forkful Team" as their source, with an internal ID of `forkful-team:<slug>` instead of a web link. Recipes that do come from a website keep its real `source_url` and `source_site`, which are shown as a link (BR-8).
- **Why:** copying recipe text from blogs risks their terms of service (BR-3), and we have no permission to reuse their photos (BR-12). Team recipes have no such problem.
- **How:** `npm run db:seed` checks the whole file first and loads nothing if anything is wrong. It only adds recipes that aren't already in the catalog, so it's safe to run again.

## 18. 2026-11-15: How sessions and email links work

- **Choice:**
  - Session cookies and email links carry a random 256-bit token. The database stores only an HMAC of it, keyed with `SESSION_SECRET`, so a copy of the database alone can't be used to log in or reset a password.
  - The session cookie is `httpOnly`, `secure` on the live site, and `SameSite=Lax`.
  - Sessions end after 30 minutes idle (NFR-15) and always within 12 hours of logging in.
  - The verification link opens a page with a "Verify my email" button instead of verifying on page load, because email scanners that preview links would otherwise use up the single-use link.
  - Forms that ask for an email address (resend link, forgot password) give the same answer whether or not an account exists. Sign-up still says when an email is taken (REQ-8.2).
- **Consequence:** changing `SESSION_SECRET` logs everyone out and cancels all unused email links.

## 19. 2026-11-15: Pages that read live data use `connection()` and `<Suspense>`

- **Choice:** the project has Next.js `cacheComponents` turned on. Any page or component that reads the database or the login cookie on each visit calls `await connection()` (or reads cookies) inside a `<Suspense>` boundary. `export const dynamic` isn't allowed with this setting.
- **Why:** it's what `cacheComponents` requires, and it lets the rest of each page (layout, headings) load instantly while the live part fills in.

## 20. 2026-11-15: Small additions to the data model

- **Choice:** compared with SRS §6.2, the database adds:
  - `recipe_ingredient.quantity_max`, for ranges like "2–3 cups" (REQ-4.13)
  - `users.is_disabled`, for REQ-6.2
  - `users.age_confirmed_at`, for the 13+ checkbox (REQ-8.3)
  - `session.token_hash` and `session.created_at`, for decision 18
  - an `app.settings` table, for decision 12
- **SRS:** add these to §6.2 and Figure B-9 in the next SRS revision.

---

## 21. 2026-11-18: User recipes and row-level security

- **Choice:**
  - User recipes live in `app.recipe`, `app.recipe_ingredient`, `app.recipe_step`, `app.tag`, and `app.recipe_tag` (SRS §6.2).
  - Row-level security is on for all five tables. One policy on each allows a row only when `owner_id` is the current user. The app says who the user is at the start of every transaction with `set_config('app.user_id', …, true)`, through `asUser()` in `src/lib/db.ts`. If a query forgets `asUser()`, the user is unset and it sees **no** recipes. Queries also keep their own `where owner_id = …`, so there are two checks (NFR-13, BR-9).
  - The policies apply to `forkful_app`, the site's role, because it doesn't own the tables and can't bypass row-level security. They are **not** forced on the owner (`neondb_owner`). The nightly `pg_dump` and any `pg_restore` run as the owner, and a forced policy would make them fail or dump zero rows.
  - The 100-recipe limit (BR-10) is checked by a database trigger that reads `recipe_cap` from `app.settings` (decision 12). It raises error code `FKCAP`, which `isLibraryFull()` recognizes. The app still checks first, to show the message before the user starts.
  - "Modified" and "Original updated" (REQ-2.3, REQ-2.6) use content hashes from `src/lib/recipes/hash.ts`. `forkful_app` can't read the catalog, so the app reads the catalog side with `catalogDb()` and compares in code. Only content counts (title, description, cuisine, servings, times, ingredients, steps), not the user's tags, notes, or photo.
- **Why:** row-level security makes the database refuse other users' rows even if a query has a bug. `set_config` with `true` lasts for just one transaction, so it's safe with Neon's pooled connections.
- **Additions to SRS §6.2** (add them in the next SRS revision, with Figure B-9):
  - `recipe.source_site` and `recipe.source_url`, copied from the catalog, so a copy can show its source (BR-8) without reading the catalog
  - `recipe.content_hash`, the copy's current hash, for "Modified"
  - `owner_id` on `recipe_ingredient`, `recipe_step`, and `recipe_tag`. Child rows point at `(recipe_id, owner_id)`, so they can't belong to one user while hanging off another user's recipe, and every policy is the same simple check.
  - `recipe_ingredient.quantity_max`, as in the catalog (decision 20)
- **Difference from SRS §6.2:** `recipe.source_catalog_id` is a plain column, **not** a foreign key to `catalog.recipe`. Copies must outlive their original (BR-6, REQ-2.6), and the `app` and `catalog` schemas stay separate (decision 3). A missing or removed original shows "Original no longer available".
- **Rejected:** a separate database role for each user (Neon's free plan and serverless connections don't suit it); checking ownership only in app code (one missed `where` would leak recipes); forcing row-level security on the owner (breaks backups, as above).

---

## 22. 2026-11-18: How catalog search matches and sorts

- **Choice:**
  - Search words match the title, cuisine, and description with full-text search (decision 6), **or** a title that is close to the words typed (`pg_trgm` word similarity of 0.5 or more, set per search in `src/lib/catalog.ts`). At pg_trgm's default of 0.6, two typos like "chiken cury" found nothing; 0.5 finds "Chicken Curry".
  - "Best match" (REQ-1.6 "relevance") ranks by the full-text score plus the title similarity. With no search words it falls back to title order. "Newest" uses the date a recipe was added to the catalog (`parsed_at`).
  - Ticking several tags shows recipes that have **all** of them. One cuisine at a time. Tags are filters only; search words don't match tags.
  - The whole search lives in the page address (`?q=…&cuisine=…&tag=…&sort=…&page=…`), so a search can be bookmarked or shared, and the form works without JavaScript.
  - One request to the database per search: the results page (with the total), the cuisine list, and the 40 most used tags.
- **Why:** meets NFR-1 and NFR-7 with room to spare. On a local test with 20,000 generated recipes, every search took 100 ms or less in the database.
- **Trade-offs:** a lower similarity threshold also lets in some weaker title matches, but they rank below the closer ones.
- **Still to do:** NFR-7 (search with 20,000 recipes) has only been measured on a local PostgreSQL copy, not on Neon. Measuring it on Neon is left for later.

---

## 23. 2026-11-18: One recipe page for catalog and own recipes

- **Choice:** `/recipe/<id>` shows a catalog recipe to anyone, or one of the logged-in user's own recipes (saved copy or private) to that user only. All three use one layout, `src/components/RecipeDetail.tsx` (REQ-1.5). An unknown id, a removed catalog recipe, and another user's private recipe all show the same "Recipe not found" page.
- **Why:** one address and one layout for every recipe, so the Library, search, and later Cooking Mode can all link the same way. Giving the same answer for "doesn't exist" and "not yours" means the page never reveals that someone else's private recipe exists (REQ-3.2, NFR-17).
- **How:** the catalog is checked first with `catalogDb()`; only if the id isn't there, and someone is logged in, is their own Library checked through `asUser()`. Malformed ids never reach the database (`isUuid()`).
- **For now:** ingredient lines show as written (`raw_text`); scaling and units come in M3. The browser tab says "Recipe" rather than the recipe's name.

---

## 24. 2026-11-18: Saving and editing copies

- **Choice:**
  - **Save a Copy** (REQ-2.1) reads the catalog recipe again when it's clicked, so a recipe removed a moment ago shows "Recipe not found/unavailable" and nothing is saved (REQ-2.4). The copy gets every field, ingredient, and step, plus the catalog's tags as the user's own tags.
  - **Already have a copy** (REQ-2.5): the recipe page says so, with "Open my copy", and the button becomes "Save another copy".
  - **The 100-recipe limit** (REQ-2.7) reads `recipe_cap` from `app.settings`. When the Library is full, the button is replaced by "Your Library is full (N of N recipes)" and a link to the Library. The database trigger from decision 21 catches two clicks at once.
  - **Editing** (REQ-2.2) is at `/recipe/<id>/edit`, for saved copies and private recipes. Saving replaces all the recipe's fields, ingredients, steps, and tags in one transaction. Leaving with unsaved changes asks first (NFR-10). If the session ran out while editing, the form keeps the changes and says to log in again in another tab.
  - **"Modified"** compares each ingredient as the line shown on the page ("1 1/2 cup flour, sifted"), not the text first imported. So saving a copy without real changes never marks it Modified, and changing it back clears it. This updates the hash described in decision 21.
  - **The form rules** (`src/lib/recipes/form.ts`) are written once, for this form, "New private recipe", and the OCR review screen (REQ-3.3, REQ-4.8).
- **Tests:** `npm test` now runs test files one at a time (`--runInBand`). Several database tests change the shared `recipe_cap` setting for a moment, and would interfere if they ran together.
- **Speed (NFR-4):** a save is one transaction (an edit is a quick ownership check and then the transaction). `tests/save-copy.test.ts` checks both finish within 5 seconds.

---

## 25. 2026-11-19: Library, private recipes, and delete

- **Library** (`/library`, REQ-10.1–10.6): every saved copy and private recipe, labeled "Saved copy" or "Private", with "Modified". Search matches the title, any ingredient, or any tag, ignoring case. Filter by one tag. Sort by last changed (the default), date added, or title. The count ("You're using 12 of 100 recipes") and the warning use `recipe_cap` and `recipe_warning_at` from `app.settings`. One database request (NFR-5): about 2 ms in the database with 100 recipes locally, and `tests/library.test.ts` checks it stays under 2 seconds on Neon.
- **Tags** (REQ-10.4) are added and removed on the recipe's edit page, and used as a filter in the Library. Tag names are unique per user regardless of case, so "Dinner" and "dinner" are one tag. A tag no longer on any recipe stays in the database but isn't shown.
- **New private recipe** (`/recipe/new`, REQ-3.1–3.6, 3.9) uses the same form as editing (`src/components/RecipeForm.tsx`) and the same checks (`src/lib/recipes/form.ts`). It's blocked with "Your Library is full (N of N recipes)" at the limit.
- **Drafts in the browser** (NFR-9): while typing, the form keeps unsaved changes in this browser's local storage, one draft per recipe being edited and one for a new recipe, per user. When the form is opened again, it offers "Restore my changes" or "Discard them". The draft is removed when the recipe is saved or the changes are discarded. Trade-off: on a shared computer, an unsaved draft stays in that browser until it's saved or discarded. Leaving with unsaved changes asks first (NFR-10, REQ-3.5).
- **Delete** (REQ-5.1–5.5): from a recipe's Delete link (one recipe) or the Library's checkboxes (several, REQ-5.4). Both go to a confirmation page, `/library/delete`, that lists the titles (REQ-5.2). Only then is anything deleted, permanently, with its ingredients, steps, and tags. Only the user's own recipes can be listed or deleted; other ids are ignored. Catalog recipes are never touched (REQ-5.3). Deleting stored photos comes with the photos issue in M3.
- **Why a confirmation page instead of a pop-up:** it works without JavaScript and with a keyboard or screen reader, and shows exactly what will be deleted.

---

## 26. 2026-12-03: Servings scaling and unit conversion

- **Choice:**
  - All the rules are pure functions in `src/lib/units.ts`, used both by the recipe page in the browser and by the server when a scaled version is kept. `tests/units.test.ts` checks a table of 54 amount conversions and 6 temperatures against standard values, each within 1% before rounding (NFR-31), plus the rounding and display rules.
  - **Servings** (REQ-1.11): a number box with − and + buttons, whole numbers from 1 to 1000. A recipe with no servings scales by batches instead (½, 1, 1½, 2, 3, or 4 × the recipe). The "Servings" fact in the page header was removed, since the control shows it.
  - **Units** (REQ-1.15, REQ-7.8): three choices, "As written", "US", and "Metric". The page starts from the user's profile preference (saved on `/profile`), or "As written" when logged out. Only units of the other system are converted; "US" leaves a US recipe alone.
  - **Which unit a converted amount uses:** metric uses mL or g below 1000, otherwise L or kg. US uses tsp below 1 tbsp, tbsp below ¼ cup, cups below 4 cups, then quarts, then gallons; weight uses oz below 1 lb, then lb. A range uses one unit for both ends.
  - **Rounding** (REQ-1.12, REQ-1.13): US amounts round to the nearest ⅛, ¼, ⅓, ½, ⅔, or ¾; metric to whole mL or g (one decimal below 10), and L or kg to two decimals. A real amount never rounds to 0. Lines with no unit, and cloves, cans, packages, slices, bunches, and sprigs, are counted: when the stored amount is a whole number, the scaled amount rounds to a whole number (at least 1) with "(rounded from 2 1/2)". A counted line stored as a fraction ("½ onion") keeps kitchen fractions. Pinch, dash, and stick scale but never convert.
  - **Metric amounts are shown as decimals** everywhere ("2.5 g", not "2 1/2 g"): `formatAmount()` in `ingredients.ts` (and the same in `seed-validate.mjs`). The seed has no metric units, so no catalog line or stored hash changes.
  - **Temperatures** (REQ-1.16): a number followed by °F or °C in a step is converted; oven temperatures round to the nearest 5 °C or 25 °F, lower ones (meat, sugar) to the degree. When a step already gives both ("350°F (175°C)"), only the one in the chosen system is shown.
  - **Keeping a scaled version** (REQ-1.14) appears once the servings are changed. On a catalog recipe, "Save as a new copy" saves the amounts, servings, units, and steps as shown, as a new copy that counts toward the limit and is marked "Modified" from the start. On the user's own recipe, "Update my recipe to these amounts" asks to confirm first. Only the servings choice and unit system are sent; the server works out the amounts again from the stored recipe.
- **Why:** one set of rules in one place keeps the page, the saved version, and later Cooking Mode (REQ-13.6) the same. Scaling in the browser is instant and doesn't touch the database.
- **Trade-offs:** without JavaScript the page shows the recipe as stored, with no servings control. Changing only the unit system doesn't offer "keep", because REQ-1.14 is about scaled versions; a kept version does use the units shown. Volume-to-weight conversion stays a future feature (Appendix E).

---

## 27. 2026-12-04: Scanning recipes with OCR

- **Choice:**
  - **In the browser** (REQ-4.9): `/recipe/new/scan` checks the file, turns PDF pages into images with PDF.js (the first 5 pages, at about 300 DPI), and reads them with Tesseract.js. Both libraries load only when a scan starts. The scan is never uploaded; its images are object URLs that are released when the page is left or another file is chosen (REQ-4.10).
  - **Files** (REQ-4.1, REQ-4.5, NFR-16): JPG, PNG, or PDF up to 10 MB, recognized by their first bytes, not their name (`src/lib/ocr/file.ts`).
  - **Tesseract settings:** English, LSTM engine, page segmentation mode 4 ("a single column of text"). On our test pages, the default automatic mode read numbered steps out of order (the numbers came out apart from their text); mode 4 kept them in order and scored 97–100%.
  - **Where the code comes from:** Tesseract.js loads its worker, engine, and English data (about 10 MB, then cached by the browser) from the jsDelivr CDN, and PDF.js loads its worker from there too. That keeps them out of our Vercel deployment and costs nothing. Only code and language data come from the CDN; the scan stays in the browser.
  - **Time limit** (REQ-4.7): 30 seconds from the start of reading; then, or on any error, the page offers Try again, Type it in (with the scan still shown), or another file.
  - **Splitting** (REQ-4.6, REQ-4.13; `src/lib/ocr/parse.ts`): headings like "Ingredients" and "Directions" when the page has them, otherwise the shape of each line (lines starting with an amount are ingredients, the rest after them are steps). The title is the first line; "Serves 4", "Prep: 10 min", and "Cook: 1 hr 15 min" fill servings and times. Steps are joined across wrapped lines, by their numbers or, without numbers, by full stops. Ingredient lines are split into quantity (fractions such as 1½ and 1 1/2, ranges such as 2–3 or 1 to 2), unit (mapped to the form's list: "Tbsp.", "T", "tablespoons" → tbsp; capital T is a tablespoon, small t a teaspoon), name, and note (after the first comma, plus anything in brackets). Common OCR slips are allowed for: bullets read as "e", "¢", or "°", "11/2" for 1 1/2, and "l cup" for 1 cup. A line that can't be split goes into the Name box as written, and the page says how many there are. One scan is one recipe (UC-4): when the text has more than one "Ingredients" heading, only the first recipe (from the top down to the next recipe's title) fills the form, and the page says how many recipes it found.
  - **Review** (REQ-4.3, REQ-4.8): the scan beside the same `RecipeForm` as manual entry, saved by the same `createRecipeAction`, so the required-field check and the 100-recipe limit are identical. The scanned text is also editable, with "Fill the form again from this text".
  - **Testing** (NFR-20, NFR-2): five of our own seed recipes, printed and scanned, with the exact printed text in `tests/fixtures/ocr/`. `tests/ocr-accuracy.test.ts` runs Tesseract.js on the scans with the same settings and checks at least 90% character accuracy (1 − edit distance ÷ expected length, ignoring line breaks and extra spaces) and a 90th percentile under 15 seconds. `tests/ocr.test.ts` checks the splitting on the printed text and on real Tesseract output.
- **Why:** Tesseract.js is free, needs no server, and keeps scans private, which the $0 and privacy constraints require. Reusing the manual form means one set of rules for saving.
- **Trade-offs:** reading speed depends on the user's device, and the first scan also waits for the English data to download. Handwriting reads poorly (SRS known limitation; better handwriting OCR is in Appendix E). Unicode fractions such as "¾" are often misread, so those lines need fixing by hand. The optional dish photo (REQ-4.12) comes with the Recipe photos issue. NFR-2 is checked by the Jest test on a laptop and by the reading time the scan page logs to the browser console.

---

## 28. 2026-12-05: Recipe photos

- **Choice:**
  - **Where:** a public Vercel Blob store, connected to the project (`BLOB_READ_WRITE_TOKEN`). Each photo is two files: a display version (at most 1,200 px on its longest side and 100 KB) and a thumbnail (at most 400 px and 20 KB), both WebP (REQ-3.7). Users' files are named `recipes/<user id>/<random UUID>.webp` and `…-thumb.webp`; the URLs go in `photo_path` and `thumb_path`, which already existed on both `app.recipe` and `catalog.recipe`. Files never change (a new photo gets a new name), so they're cached for a year.
  - **Two steps of compression:** the browser checks the chosen file by its content (JPG or PNG, at most 10 MB; NFR-16) and shrinks it to at most 1,200 px, as WebP, or as JPEG in browsers that can't write WebP (Safari, including on iPhone). The server then makes the final WebP files with `sharp` (already installed with Next.js; now a direct dependency), trying lower quality and then smaller sizes until each fits its limit. Decoding it on the server also proves the upload really is an image, and the camera's orientation is applied and its metadata (including location) dropped. The SRS says the browser compresses; it still does most of it, but only the server can guarantee WebP for every browser, which NFR-16 requires.
  - **In the form:** `PhotoField` inside `RecipeForm` (new, edit, and scanned recipes; REQ-3.7, REQ-4.12). The shrunk photo goes with the form in a hidden file field; `photoAction` says keep, replace, or remove. The photo is stored before the recipe is saved, and deleted again if the save fails. It isn't kept with the browser draft (NFR-9), since files can't be.
  - **Saved copies** (REQ-2.8): the copy points at the catalog photo's files instead of copying them, so 100 copies cost no extra storage. Only files under the user's own folder are ever deleted (`isOwnPhotoUrl`), so deleting or re-photographing a copy never touches the catalog's file. A new photo alone doesn't make a copy "Modified" (photos aren't in the content hash).
  - **Deleting** (REQ-3.8, REQ-5.5): the database change happens first and lists the user's own files that are no longer used; then they're deleted from Blob. A failed Blob delete is only logged (the file is left over).
  - **Showing:** the recipe page shows the display version; the catalog results and the Library show only thumbnails, lazily loaded, with `/recipe-placeholder.svg` when there's no photo (REQ-1.9, REQ-10.7, NFR-3). Plain `<img>`: the files are already small WebP, and Next.js image optimization would use up the Hobby plan's image quota.
  - **Catalog photos:** the catalog has the columns and shows photos, but no photos yet. They're added by the System Admin with the Curation issue, which records each photo's owner or license (BR-12), in `catalog.recipe.extra` unless a column is added then.
- **Why:** Vercel Blob is in the same free Hobby plan as the site (1 GB storage). Server-side WebP makes the "only WebP is stored" rule true in every browser.
- **Trade-offs:**
  - Public Blob URLs: anyone with a photo's URL can see that photo, but the URL can't be guessed and is only shown to the recipe's owner, and no recipe text is exposed. Private Blob would need every image to go through our functions.
  - Hobby Blob limits: 1 GB storage, 2,000 advanced operations (uploads, lists) and 10,000 simple operations (uncached reads) a month, and 10 GB transfer; going over blocks Blob for up to 30 days. Each photo upload is 2 advanced operations, so about 1,000 photo saves a month. Deletes are free. The storage check for the admin console (REQ-6.4) should list blobs rarely.
  - A Blob or sharp failure means the recipe isn't saved; the message suggests saving without the photo.

---

## 29. 2026-12-05: Profile and account deletion

- **Choice:**
  - **Current password for every change** (UC-7 step 3, A1): username, email, password, and deleting the account all ask for it; only the unit preference doesn't. A wrong password changes nothing.
  - **Username** (REQ-7.2): same rules and case-insensitive uniqueness as sign-up; changing only its case is allowed.
  - **Password** (REQ-7.2, REQ-7.4): after a change, every other session on the account is ended (`endOtherSessions`); this browser stays logged in.
  - **Email** (REQ-7.3, REQ-7.7): a single-use `email_change` link (the `auth_token` table already had `new_email`) is sent to the new address, and a notice to the current one, so a stolen password can't quietly move an account. The old email stays until the link is used. A newer request or "Cancel the email change" makes older links stop working; links expire after 24 hours, and the daily cleanup removes them. The link opens `/confirm-email`, which asks for a click, like `/verify`, so email scanners can't use it up. If someone else has taken the address by then, nothing changes.
  - **Deleting** (REQ-7.5, REQ-7.6, UC-7 A2): `/profile/delete` says what will go (with the recipe count), then needs a tick and the current password. One `delete from app.users` removes the account; the database cascades remove its recipes, ingredients, steps, tags, sessions, and links. The user's own photos are then deleted from Blob (catalog photos on their copies stay). The session ends and `/account-deleted` confirms it. Backups: only the last 7 nightly backups are kept, so the data is gone from them within 7 days. `deleteAccountData()` does the work without the checks, for the admin's delete (REQ-6.3).
  - **Admins** can't delete their own account from the Profile page, so the site always keeps an admin.
- **Why:** follows UC-7 as written, reuses the existing token table, email links, and cascades, and keeps every change all-or-nothing.
- **Trade-offs:** the account-deleted page can't prove the backups are gone; that relies on keeping only 7 nightly backups. A user who loses access to their old email can still change it, since only the password is needed; that's what UC-7 specifies.

---

## 30. 2026-12-05: Admin console

- **Choice:**
  - **Who:** `/admin` and its pages and actions check the admin role on every request (REQ-9.6). Logged-out visitors are sent to log in; logged-in non-admins get "not found", so the console doesn't show it exists. The header shows an "Admin" link to admins only.
  - **Accounts** (REQ-6.1): username, email, role, status (Active, Disabled, Not verified), recipe count, and join date, newest first, with a search by username or email (500 shown at most). Row-level security only shows the site one user's recipes at a time, so recipe counts come from a new `SECURITY DEFINER` function, `app.recipe_counts()`, that returns counts only, never recipe content. It's granted to `forkful_app`; the site only calls it for admins.
  - **Actions** (UC-6): disable and delete go through a confirmation page (`/admin/accounts/<id>?action=…`); re-enable and role changes are one click. Disabling also ends the account's sessions at once (login was already blocked by `is_disabled`); recipes are kept (REQ-6.2). Deleting reuses `deleteAccountData()` from the profile work, then deletes the account's own photos (REQ-6.3). An admin can't disable, demote, or delete their own account (UC-6 A1), so there's always an admin.
  - **Storage** (REQ-6.4, NFR-8, UC-6 A3): the database size is read live (`pg_database_size`), against Neon's free 0.5 GB (512 MB). Photo storage is measured only when the admin presses "Measure photo storage now", because listing Blob files costs part of the free plan's 2,000 monthly advanced operations; the result is saved in `app.settings` (`photo_storage`) with its time. Either over the warning level (80% by default) shows a warning.
  - **Settings** (NFR-29): the recipe limit, the Library warning level, and the storage warning percent are edited on the console and saved in `app.settings`; the site and the database trigger read them on every use, so changes apply at once with no redeploy.
  - **Results** go back through `/admin?done=…&name=…` or `?error=<code>`; the page shows fixed messages for the codes, never text taken from the URL.
- **Why:** follows UC-6, keeps row-level security in place for everything except a count, and stays inside the free Blob limits.
- **Trade-offs:** `pg_database_size` is close to, but not exactly, what Neon bills. Photo storage can be out of date until measured again. Any `forkful_app` connection can call `app.recipe_counts()`; it only reveals how many recipes each account id has.

---

## 31. 2026-12-05: Catalog curation

- **Choice:**
  - **Where:** `/admin/catalog` (linked from the admin console), admins only, with the same checks as the console (REQ-9.6).
  - **Writes go through `catalog_writer`** (BR-7, NFR-18): a new `catalogWriteDb()` in `db.ts`, used only by `src/lib/curation.ts` (and later the import). `DATABASE_URL_CATALOG_WRITE` now has to be set on Vercel too. Reads stay on `catalog_reader`.
  - **Dashboard** (REQ-11.1): failed imports from a new `app.catalog_import` table (the one in §6.2; the import issue fills it), with the address, error, time, and who asked, until an admin dismisses them; and catalog recipes that need a look: marked failed, flagged with a note, no ingredients or no steps, ingredient lines that weren't split, or a photo without a recorded owner or license (BR-12). A title search finds any catalog recipe, including removed ones.
  - **Editing** (REQ-11.2): the same `RecipeForm` as user recipes (without "My notes"), plus source site and address, status (Active or Failed), photo owner or license, and a flag note (kept in `catalog.recipe.extra` as `photo_credit` and `flag`). A photo can't be saved without its credit (BR-12). Catalog photos go in Blob under `catalog/`. Saved copies aren't changed; they show "Original updated" (REQ-2.6).
  - **Two admins at once** (UC-11 A2): the form carries the recipe's `updated_at` as a version; the save only happens if it still matches, otherwise the admin is told to reload and reapply (their typing is kept as a browser draft). Because the Neon HTTP transaction is a fixed list of statements, the update writes a random marker into `extra`, and the ingredient and step changes only run if that marker is there.
  - **Removing** (REQ-11.3, UC-11 A1, BR-6): a confirmation page says how many saved copies exist (counted by a new `SECURITY DEFINER` function, `app.catalog_copy_count()`, which returns a count only). Removing sets `status = 'removed'`: the recipe leaves search and its page, copies keep working and show "Original no longer available", and it can be restored. Nothing is deleted, so source-site removal requests can be handled the same way.
  - **Photos:** a replaced catalog photo's files are deleted only when the recipe has no saved copies, since copies point at the same files (decision 28).
- **Why:** keeps the catalog writable only by the admin's role, reuses the recipe form and its checks, and never touches users' copies.
- **Trade-offs:** the dashboard checks are computed on each visit (fine at catalog size; an index or stored flag would be needed for tens of thousands of recipes). There's no history of edits (the audit log is in Appendix E).

---

## 32. 2026-12-05: Import by URL

- **Choice:**
  - **Where:** `/admin/import` (linked from the console and curation), admins only. Every attempt is a row in `app.catalog_import` (new `parsed` column holds the preview), so failures show on the curation dashboard (REQ-11.1) and the page lists recent imports.
  - **Address** (REQ-12.2): http or https only, no user name or password; the "#…" part and tracking parameters (`utm_…`, `fbclid`, …) are dropped, so one page has one address (REQ-12.3). Already in the catalog: the existing entry is shown and nothing is fetched (A3).
  - **Safety:** the server only fetches public addresses. Local names, private and link-local IP ranges (including the cloud metadata address) are refused, and every host is looked up in DNS, including after each redirect (at most 4). 10-second time limit, 3 MB page limit.
  - **Site rules** (BR-3, A2): the site's robots.txt is fetched first and followed for the agent `ForkfulBot` (RFC 9309: most specific group, longest match, Allow wins ties; no robots.txt means allowed; a site error means we don't fetch). A `noai` robots meta tag or `X-Robots-Tag` also stops it. Terms of use can't be read by a program, so the admin must tick "I checked this site's terms" before adding. One page per request; nothing is crawled.
  - **Reading** (REQ-12.6): the first schema.org `Recipe` in the page's JSON-LD (top level, in a list, or in `@graph`); none means it's not a recipe page. Title, description, cuisine, servings (first number in `recipeYield`), prep and cook times (ISO 8601 durations), tags (`recipeCategory` and `keywords`), ingredients, and steps (strings, `HowToStep`, `HowToSection`). HTML is removed and entities decoded; long fields are cut to the form's limits. The source site is the page's `og:site_name`, the publisher, or the host.
  - **Ingredients** (REQ-12.8): split with `parseIngredientLine` from the OCR work (REQ-4.13); lines that can't be split are kept as written, and the curation dashboard lists them.
  - **Preview and confirm** (REQ-12.4, A4): nothing touches the catalog until the admin confirms; discarding marks the import rejected. Confirming inserts through `catalog_writer` (BR-7), and the recipe is searchable at once (REQ-12.5).
  - **No photos** (REQ-12.7, BR-12): the page's image is never fetched or stored; the preview says it was left out, and a photo can be added in curation with its credit.
  - **Failures** (NFR-27): every problem becomes a recorded, explained result; nothing an import does can affect accounts, Libraries, or OCR.
- **Why:** JSON-LD is how most recipe sites publish recipes for search engines, so one reader covers most sites without scraping page layouts.
- **Trade-offs:** sites without JSON-LD can't be imported. The terms check relies on the admin. The fetch runs inside a Vercel function, so a very slow site uses up to about 20 seconds of it (robots.txt plus the page).

## 33. 2026-12-05: Cooking mode and the print view

- **Choice:**
  - **Where** (REQ-13.1): a **Cooking Mode** button on every recipe page, catalog or own, for guests too (§3.6). It opens a full-screen `<dialog>` over the recipe page, not a separate page, so the servings and units chosen on the page carry over and changes made in cooking mode show on the page afterwards (REQ-13.6). `ScaledRecipe` owns the amounts and the step; the controls are one component used in both places.
  - **The view** (REQ-13.2): one step at a time in large text, Next and Previous (also the ← and → keys), "Step n of N" read out by screen readers, and the ingredient list behind an "Ingredients" disclosure. Steps show converted oven temperatures like the page does.
  - **Screen on** (REQ-13.3, REQ-13.5): the Screen Wake Lock API (`navigator.wakeLock.request('screen')`). If the browser doesn't have it, refuses (battery saver, for one), or drops the lock later, cooking mode carries on and says the screen may sleep.
  - **Ending** (REQ-13.4): Finish on the last step, Exit (or Escape), switching tabs or apps, or 60 minutes. Each releases the lock and returns to the recipe page. After a tab switch or the time limit, the page says why it ended and offers to carry on from the same step; Finish and Exit start over next time.
  - **Print** (REQ-13.7): a Print button and print styles: the recipe only (no menus, buttons, or controls), with the amounts as shown on screen and a line saying which servings and units they are. The allergen notice is kept (NFR-11).
  - **Logic** in `src/lib/cooking.ts` (step state, exit messages, the wake-lock wrapper), tested in `tests/cooking.test.ts` with a fake Wake Lock API.
- **Why:** a dialog keeps one copy of the scaling state and needs no new route or server work. Ending on a tab switch is what REQ-13.4 asks for; offering to carry on makes that less annoying mid-recipe.
- **Trade-offs:** cooking mode needs JavaScript (the page itself doesn't). Browsers without the Wake Lock API (older Firefox and Safari) can't keep the screen on; they get the notice. A phone locking its screen counts as switching away, so it ends cooking mode too.

---

## If a free plan changes

If a provider lowers its free limits:

- Move to another free option from SRS §6.5. The spare laptop + Tailscale Funnel is the backup plan.
- Or lower the recipe limit in BR-10. Because of decision 12, that's a settings change, not a redeploy.
