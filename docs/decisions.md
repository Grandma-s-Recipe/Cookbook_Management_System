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

- **Choice:** user recipes live in `app.recipe` and its child tables (ingredients, steps, tags). Row-level security is on for all of them: a row is visible only when `owner_id` is the user set by `asUser()` (`set_config('app.user_id', …, true)`, for one transaction). Queries also filter by `owner_id`, so there are two checks (NFR-13, BR-9). The policies apply to `forkful_app`; they aren't forced on the owner, so backups still dump every row.
- **Recipe limit** (BR-10): a database trigger reads `recipe_cap` from `app.settings` and raises `FKCAP`. The app checks first, to show the message.
- **"Modified" and "Original updated"** (REQ-2.3, REQ-2.6): content hashes (`src/lib/recipes/hash.ts`) of the title, description, cuisine, servings, times, ingredients, and steps. Tags, notes, and the photo don't count.
- **Differences from SRS §6.2** (for the next SRS revision): `recipe` adds `source_site`, `source_url`, and `content_hash`; the child tables carry `owner_id`; `recipe_ingredient.quantity_max` as in the catalog. `source_catalog_id` is a plain column, not a foreign key, so copies outlive their original (BR-6).
- **Why:** the database refuses other users' rows even if a query has a bug.
- **Rejected:** a database role per user (doesn't suit serverless connections); ownership checks only in app code (one missed `where` would leak recipes).

---

## 22. 2026-11-18: How catalog search matches and sorts

- **Choice:** search words match the title, cuisine, and description with full-text search, or a title close to the words typed (`pg_trgm` word similarity of 0.5 or more, so "chiken cury" finds "Chicken Curry"). "Best match" adds the two scores; "Newest" uses `parsed_at`. Several tags must all match; one cuisine at a time. The whole search is in the page address, so it can be bookmarked and works without JavaScript. One database request per search.
- **Why:** meets NFR-1 and NFR-7: 100 ms or less locally with 20,000 recipes.
- **Measured on Neon (2026-12-06):** with 20,000 recipes every search took 210 ms or less (`tests/scale.test.ts`; see `docs/performance.md`).

---

## 23. 2026-11-18: One recipe page for catalog and own recipes

- **Choice:** `/recipe/<id>` shows a catalog recipe to anyone, or one of the logged-in user's own recipes to that user only, in one layout (`RecipeDetail`, REQ-1.5). Unknown ids, removed recipes, and other users' private recipes all show the same "Recipe not found".
- **Why:** one address and layout for every recipe. Giving the same answer for "doesn't exist" and "not yours" never reveals a private recipe (REQ-3.2, NFR-17).
- **Limit:** the browser tab says "Recipe" rather than the recipe's name.

---

## 24. 2026-11-18: Saving and editing copies

- **Choice:**
  - **Save a Copy** reads the catalog recipe again when clicked (REQ-2.4) and copies every field plus the catalog's tags. An existing copy is offered first (REQ-2.5); a full Library shows the limit message instead (REQ-2.7).
  - **Editing** (`/recipe/<id>/edit`) replaces the fields, ingredients, steps, and tags in one transaction, and warns before leaving with unsaved changes (NFR-10).
  - **"Modified"** compares ingredients as displayed, so saving without real changes never marks a copy Modified.
  - One set of form rules (`src/lib/recipes/form.ts`) for editing, new recipes, and the OCR review.
- **Tests:** `npm test` runs files one at a time (`--runInBand`), because some tests briefly change the shared recipe limit.

---

## 25. 2026-11-19: Library, private recipes, and delete

- **Library** (REQ-10.1–10.6): saved copies and private recipes with their labels; search by title, ingredient, or tag; one tag filter; three sorts. The count and warning come from `app.settings`. One database request (NFR-5).
- **Tags** are per user, ignore case, and are edited on the recipe's edit page.
- **New private recipe** uses the edit form and its checks.
- **Drafts** (NFR-9): unsaved form changes are kept in the browser's local storage, per user and recipe, with "Restore" or "Discard" when the form opens again. On a shared computer, a draft stays until it's saved or discarded.
- **Delete** (REQ-5.1–5.5): one recipe or several, always through a confirmation page that lists the titles. A page rather than a pop-up works without JavaScript and with screen readers. Only the user's own recipes can be deleted.

---

## 26. 2026-12-03: Servings scaling and unit conversion

- **Choice:**
  - Pure functions in `src/lib/units.ts`, used by the page and by the server when a scaled version is kept. `tests/units.test.ts` checks 54 conversions and 6 temperatures within 1% (NFR-31).
  - **Servings:** 1 to 1000 with − and +; a recipe without servings scales by batches (½× to 4×).
  - **Units:** "As written", "US", or "Metric", starting from the profile preference (REQ-7.8). Converted amounts use a sensible unit (tsp, tbsp, cup, quart; mL or L; oz or lb; g or kg).
  - **Rounding:** US amounts to kitchen fractions, metric to whole mL or g (REQ-1.12). Counted items round to whole numbers with "(rounded from …)" (REQ-1.13). Metric amounts show as decimals.
  - **Temperatures** in steps convert; oven temperatures round to the nearest 5 °C or 25 °F (REQ-1.16).
  - **Keeping a scaled version** (REQ-1.14): a new copy of a catalog recipe, or an update to the user's own after confirming. The server works out the amounts again.
- **Why:** one set of rules keeps the page, kept versions, and Cooking mode the same, and scaling is instant.
- **Trade-offs:** no scaling without JavaScript. Changing only the units doesn't offer "keep". Volume-to-weight stays in Appendix E.

---

## 27. 2026-12-04: Scanning recipes with OCR

- **Choice:**
  - `/recipe/new/scan` reads a JPG, PNG, or PDF (up to 10 MB and 5 pages, checked by content) in the browser. PDF.js turns pages into images, and Tesseract.js reads them (English, page segmentation mode 4, which kept numbered steps in order). Both load from jsDelivr only when a scan starts. The scan is never uploaded (REQ-4.9, REQ-4.10).
  - After 30 seconds or an error, the page offers Try again, Type it in, or another file (REQ-4.7).
  - `src/lib/ocr/parse.ts` splits the text into title, servings, times, ingredients, and steps, by headings or the shape of each line. Ingredient lines are split into quantity, unit, name, and note, allowing for common OCR slips; lines that can't be split stay as written (REQ-4.13). One scan fills one recipe; if it finds several, the page says so.
  - The review uses the same form and save action as manual entry (REQ-4.8).
  - **Accuracy test:** five printed seed recipes in `tests/fixtures/ocr/`, checked for 90% character accuracy and 15 seconds (NFR-20, NFR-2).
- **Why:** free, no server, and scans stay private.
- **Trade-offs:** speed depends on the device, and the first scan downloads about 10 MB of language data. Handwriting and fractions like "¾" read poorly.

---

## 28. 2026-12-05: Recipe photos

- **Choice:**
  - A public Vercel Blob store. Each photo is a display WebP (at most 1,200 px and 100 KB) and a thumbnail (at most 400 px and 20 KB) (REQ-3.7), with a random name in the user's folder.
  - The browser checks the file by its content (NFR-16) and shrinks it. The server makes the final WebP files with `sharp`, which also proves the file is an image and drops location data. **Difference from the SRS:** the SRS says the browser compresses to WebP, but Safari can't write WebP, so the server does the last step.
  - Saved copies point at the catalog photo's files instead of copying them. Only files in the user's own folder are ever deleted (REQ-2.8, REQ-3.8, REQ-5.5).
  - Recipe pages show the display version; lists show only thumbnails, with a placeholder when there's no photo (REQ-1.9, REQ-10.7, NFR-3). Plain `<img>`, to stay out of the Hobby plan's image quota.
- **Why:** Blob is in the same free plan (1 GB).
- **Trade-offs:** anyone with a photo's URL can see it, but URLs can't be guessed. The free plan allows about 1,000 photo uploads a month. If Blob or `sharp` fails, the recipe isn't saved, and the message suggests saving without the photo.

---

## 29. 2026-12-05: Profile and account deletion

- **Choice:**
  - Changing the username, email, or password, or deleting the account, needs the current password (UC-7). A password change ends the account's other sessions.
  - A new email gets a single-use link that lasts 24 hours, and a notice goes to the old address. The old email stays until the link is used (REQ-7.3, REQ-7.7).
  - Deleting (`/profile/delete`, REQ-7.5) removes the account and, by database cascades, everything it owns, then its own photos. Backups age out within 7 days (REQ-7.6).
  - Admins can't delete their own account here, so there's always an admin.
- **Why:** follows UC-7 and reuses the existing tokens, emails, and cascades.
- **Trade-offs:** anyone who knows the password can change the email, as UC-7 specifies.

---

## 30. 2026-12-05: Admin console

- **Choice:**
  - `/admin` checks the admin role on every request; non-admins get "not found" (REQ-9.6).
  - The accounts list shows recipe counts (REQ-6.1). Row-level security hides other users' recipes, so the counts come from `app.recipe_counts()`, a `SECURITY DEFINER` function that returns counts only.
  - Disable (which also ends sessions), re-enable, change role, and delete, with confirmation pages for disable and delete (REQ-6.2, REQ-6.3). Admins can't do these to their own account.
  - **Storage** (REQ-6.4, NFR-8): the database size is read live. Photo storage is measured only on request, to save Blob operations. Both warn at 80%.
  - **Settings** (NFR-29): the recipe limit and warning levels are kept in `app.settings` and apply at once, with no redeploy.
- **Why:** follows UC-6 and keeps row-level security for everything but a count.
- **Trade-offs:** the database size is close to, not exactly, what Neon bills. Photo storage can be out of date until it's measured again.

---

## 31. 2026-12-05: Catalog curation

- **Choice:**
  - `/admin/catalog`, admins only. Catalog changes go through `catalog_writer` with `catalogWriteDb()` (BR-7, NFR-18).
  - The dashboard lists failed imports (new `app.catalog_import` table) and recipes that need a look: marked failed, flagged, missing ingredients or steps, ingredient lines not split, or a photo without a credit (REQ-11.1, BR-12).
  - Editing uses `RecipeForm`, plus the source, status, photo credit, and flag note (kept in `extra`) (REQ-11.2).
  - If another admin saved the recipe first, the save is refused (UC-11 A2), using `updated_at` as a version.
  - Removing sets the status to `removed`, after a confirmation that shows how many saved copies exist. Copies keep working, and the recipe can be restored (REQ-11.3, BR-6).
- **Why:** only the admin's role can change the catalog, and users' copies are never touched.
- **Trade-offs:** the dashboard checks run on each visit. There's no history of edits.

---

## 32. 2026-12-05: Import by URL

- **Choice:**
  - `/admin/import`, admins only. Every attempt is recorded in `app.catalog_import`, so failures show in curation (REQ-11.1).
  - **Address** (REQ-12.2, REQ-12.3): http or https only, with tracking parameters dropped. An address already in the catalog shows the existing recipe. Only public addresses are fetched, checked again after every redirect.
  - **Site rules** (BR-3): robots.txt is followed for `ForkfulBot`, a `noai` tag also stops the import, and the admin confirms the site's terms. One page per request.
  - The page's schema.org Recipe JSON-LD is read (REQ-12.6), and ingredients are split with the OCR parser (REQ-12.8). The recipe is added through `catalog_writer` only after the admin confirms the preview (REQ-12.4, REQ-12.5). Photos are never copied (REQ-12.7).
  - Every problem ends as a recorded, explained result (NFR-27).
- **Why:** most recipe sites publish JSON-LD for search engines, so one reader covers them without scraping page layouts.
- **Trade-offs:** sites without JSON-LD, or that block bots, can't be imported. The terms check relies on the admin.

---

## 33. 2026-12-05: Cooking mode and the print view

- **Choice:**
  - A Cooking Mode button on every recipe page opens a full-screen dialog over the page (REQ-13.1), using the page's servings and units (REQ-13.6).
  - One step at a time in large text, with Next and Previous (or the arrow keys) and an ingredient list to open (REQ-13.2).
  - The Screen Wake Lock API keeps the screen on; if the browser can't, the page says so (REQ-13.3, REQ-13.5).
  - Cooking mode ends on Finish, Exit, a tab switch, or after 60 minutes (REQ-13.4). After a tab switch or the time limit, the page offers to carry on from the same step.
  - **Print** (REQ-13.7): print styles show only the recipe, with the amounts on screen.
- **Why:** a dialog needs no new page and keeps one copy of the scaling.
- **Trade-offs:** cooking mode needs JavaScript. Browsers without Wake Lock show the notice. A phone locking its screen counts as switching away.

---

## 34. 2026-12-05: Site style, palettes, and heading font

- **Choice:**
  - A cottage-kitchen look in plain CSS (`src/app/forkful.css`): aged-paper background, a holly sprig under page titles, lace scallops under the header, stitched recipe cards, and silver rules. The decorations are CSS gradients and one inline SVG mask, with no image files.
  - Three palettes, each with a light and a dark set that follows the device: Autumn bouquet (default), Silverware, and Grandma's kitchen. Visitors choose one in the footer. The choice is kept in the browser's `localStorage`, not in the account, and a small script in `<head>` applies it before the page paints.
  - Headings use Cormorant Garamond through `next/font`, downloaded at build time and served from our own site. Body text stays in the system font.
  - Every text color pair passes WCAG 2.1 AA (4.5:1), and control borders and the focus ring pass 3:1 (NFR-22). Print and cooking mode leave the decorations out.
- **Why:** a warmer, more welcoming look without a CSS library, still at $0, and with no request to Google from visitors' browsers.
- **Trade-offs:** six color sets to keep in contrast whenever one changes. The palette doesn't follow a user to another browser. One more font file to load.

---

## 35. 2026-12-06: Help, privacy policy, terms, and the Admin Guide

- **Choice:**
  - One `/help` page holds the how-to guides, questions and answers, the privacy policy (`#privacy`), the terms of use (`#terms`), a note for website owners about ForkfulBot (`#forkfulbot`), and contact details, with a contents list at the top. The footer’s links point at its sections.
  - Contact is the team’s mailbox, [forkful.app@outlook.com](mailto:forkful.app@outlook.com), which already sends Forkful’s emails. Account, data, and removal requests stay private there. GitHub issues are offered for bug reports only.
  - The Admin Guide is `docs/admin-guide.md`, with `docs/Forkful_Admin_Guide.pdf` made from it (SRS §2.7). It covers accounts, storage and settings, curation, import, the parser and OCR settings, the seed catalog, backups and restoring, and troubleshooting.
- **Why:** one page is easy to keep in step with the code, and every number in it (timeouts, limits, retention) comes from the code.
- **Trade-offs:** a long page; the contents list and section links make up for it. Someone has to check the mailbox, because removal requests are due within 5 business days.
- **Difference from the SRS:** §2.7 also mentions a video tutorial, which isn’t in v1.0. Update §2.7 in the next SRS revision.

---

## If a free plan changes

If a provider lowers its free limits:

- Move to another free option from SRS §6.5. The spare laptop + Tailscale Funnel is the backup plan.
- Or lower the recipe limit in BR-10. Because of decision 12, that's a settings change, not a redeploy.
