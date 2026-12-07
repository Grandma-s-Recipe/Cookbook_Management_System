# Forkful v1.0 demo script

About 12 minutes, plus questions. It follows the main use cases in the order a new visitor would meet them, then shows the admin side, then what's behind it. Live site: <https://forkful-recipe-manager.vercel.app>

## Before the demo (the day before, and again 15 minutes before)

- [ ] Two accounts, both verified, with passwords you can type quickly:
  - a **home cook** account for the demo (for example `demo_cook`) whose Library has 3–4 recipes with tags, one of them a saved copy you've edited;
  - your **admin** account.
- [ ] A **printed recipe** (one of the OCR test pages in `tests/fixtures/ocr/` works well) and a phone or webcam to photograph it. Keep a saved photo of it as a backup.
- [ ] A recipe page address to import that works with ForkfulBot (for example a Smitten Kitchen or Budget Bytes recipe). Try it the day before, then discard the preview; keep a second address as a backup.
- [ ] Open the site once 15 minutes before so the database is awake, and log in on a second browser window as the admin.
- [ ] Phone: the site open, screen brightness up, battery saver off (for cooking mode).
- [ ] Browser zoom at 125% or so, so the room can read it. Close other tabs and notifications.

## 1. The problem (30 seconds)

> Home cooks keep recipes on paper, in bookmarks, and in screenshots. Forkful puts them in one private cookbook: copy recipes from a public catalog and change them freely, type in or scan your own, and cook from your phone. It runs entirely on free plans, so it can stay online after the class.

## 2. Find a recipe as a guest (UC-1, 2 minutes)

1. Open the home page, then **Search**. Point out you're not logged in.
2. Type `chiken cury` and press **Search**: typos still find Chicken Curry (REQ-1.2).
3. Choose a cuisine, tick a tag, and press **Search** (the hint under the filters reminds people to). Show the result count and **Remove** on a filter (REQ-1.3, REQ-1.6, REQ-1.7).
4. Open a recipe: source name and link, the allergen notice (BR-8, NFR-11).
5. Change **Servings** and switch **Units** to Metric: amounts change on screen only (REQ-1.11, REQ-1.15).

## 3. Save a copy and make it yours (UC-8, UC-9, UC-2, 2 minutes)

1. Click **Save a Copy** while logged out: it asks you to log in (point to **Create an account**: 13+ confirmation, email verification).
2. Log in as `demo_cook`. Back on the recipe, click **Save a Copy**: the copy opens at once. *Two clicks from search results (NFR-21).*
3. **Edit recipe**: change an amount and add a note, save. The copy shows **Modified**; the catalog recipe is unchanged (REQ-2.1–2.3).

## 4. Your own recipes (UC-3, UC-4, 2½ minutes)

1. **Library → New private recipe**: show separate amount, unit, and ingredient fields, and the required-field check by saving with no title (REQ-3.3, REQ-3.9).
2. Open **Scan a printed recipe** and photograph the printed page. While it reads: *the scan never leaves this device; the text is read in the browser* (REQ-4.9).
3. In the review, point out the image beside the form and the split ingredient lines; fix anything misread and save (REQ-4.3, REQ-4.13).
   - *If the scan is slow or fails:* use the saved photo, or show **Type it in** (REQ-4.7).

## 5. The Library (UC-10, UC-5, 1 minute)

1. Search the Library by an ingredient, pick a tag, change the sort, press **Search** (REQ-10.2–10.4).
2. Show the “X of 100 recipes” count (REQ-10.6).
3. Tick two recipes and **Delete selected…**, then confirm (REQ-5.4). (Have two throwaway recipes ready.)

## 6. Cook from the phone (UC-13, 1½ minutes)

1. On the phone, open a recipe and tap **Cooking Mode**: one step at a time in large text, the screen stays on (REQ-13.2, REQ-13.3).
2. Open **Ingredients**, change servings inside cooking mode, tap **Next** twice.
3. Back on the laptop, show **Print**'s preview: just the recipe, black on white (REQ-13.7).
4. In the footer, switch **Colors** to another palette; mention dark mode follows the device.

## 7. The admin side (UC-6, UC-11, UC-12, 2 minutes)

Switch to the admin window.

1. **Admin console**: accounts with role, status, and recipe count; database and photo storage against the free limits (REQ-6.1, REQ-6.4). Don't disable or delete real accounts during the demo.
2. **Import a recipe by URL**: paste the prepared address, **Read the page**, show the preview (ingredients split, no photo copied), tick the terms box, **Add to the catalog**. Search for it: it's there at once (REQ-12.1–12.7).
   - *If the site refuses (HTTP 403):* that's the site's choice (BR-3); use the backup address, or show the failure listed in **Catalog curation**.
3. **Catalog curation**: open the recipe you just imported and **Remove** it; show the confirmation counting saved copies (REQ-11.3). Mention a removed recipe can be restored, and users' copies are never touched (BR-6).

## 8. Behind the scenes (1 minute)

- **Privacy:** the database itself only lets each user reach their own recipes (row-level security), and tests check it (NFR-13, NFR-17).
- **Speed:** search answers in about 0.2 s even with 20,000 recipes; 100 people searching at once got answers within about half a second (`docs/performance.md`).
- **Accessibility:** Lighthouse accessibility 100, keyboard and screen-reader checked (`docs/accessibility.md`).
- **Cost:** $0 with no card: Vercel, Neon, Vercel Blob, Brevo, GitHub Actions; nightly encrypted backups, with a restore test.
- **Tests:** 452 automated tests, 82% coverage of the service code (target 70%).

## 9. Wrap-up (30 seconds)

> Everything in the SRS's v1.0 scope is built. Ideas for later, like collections, a Trash, and data export, are in SRS Appendix E. Questions?

## If something goes wrong

| Problem | What to do |
| --- | --- |
| “This page couldn't be loaded” | The database is waking up: click **Try again**. (This is why you open the site 15 minutes early.) |
| Verification email slow | Use the pre-verified `demo_cook` account; mention emails can land in spam. |
| Wi-Fi drops | Show `docs/accessibility.md`, `docs/performance.md`, and the screenshots in the SRS while it comes back. |
| Logged out mid-demo | Sessions end after 30 minutes idle; log in again (NFR-15). |

## After the demo

- Delete the throwaway recipes and anything imported for the demo, unless you want to keep it.
- If you made extra demo accounts, delete them from the admin console.
