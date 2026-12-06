# Accessibility, phones, and browsers: checks

For the Final issue covering NFR-19, NFR-21, NFR-22, NFR-23, NFR-24, and NFR-30. Fill in the tables as you check; they're the record for the final report. Use the live site ([forkful-recipe-manager.vercel.app](https://forkful-recipe-manager.vercel.app)) unless a row says otherwise, and note anything fixed in the Notes column.

## What the code already does

- **Forms:** every field has a visible label. After a failed submit, focus moves to the first field with a problem, and its message is linked to the field, so screen readers read both. General problems show in a message at the top of the form.
- **Recipe form:** after Add, Remove, Up, or Down on an ingredient or step, focus goes to a sensible field instead of the top of the page.
- **Scan page:** each stage (reading, failed, review) moves focus to its main message.
- **Cooking mode:** a real modal dialog; Escape exits; focus returns to the Cooking Mode button afterwards. Step changes are announced.
- **Feedback (NFR-19):** every save, delete, and change ends in a message ("Saved to your Library", "2 recipes were deleted", …) or an error.
- **Errors (NFR-24):** messages say what happened, why, and what to do. Unexpected failures show "This page couldn’t be loaded" with Try again, instead of Next.js's default page. Unknown addresses show a "Page not found" page.
- **Contrast (NFR-22):** every text color in all three palettes, light and dark, is at least 4.5:1; input borders and the focus ring at least 3:1 (decision 34).
- **Tab titles:** every page has its own; recipe pages show the recipe's title.
- **NFR-21:** from search results, a logged-in user saves a copy in **2 clicks**: the recipe's title, then Save a Copy (the copy opens straight away).

## 1. Accessibility checker (NFR-22)

In Chrome: open the page, press F12, choose **Lighthouse**, tick only **Accessibility**, choose **Desktop** or **Mobile**, and click **Analyze page load**. For a second opinion, the free **axe DevTools** extension adds an "axe DevTools" tab; click **Scan all of my page**. Log in first for pages that need it (Lighthouse keeps your login).

| Page | Lighthouse score | axe issues | Notes |
| --- | --- | --- | --- |
| Home `/` | | | |
| Search `/catalog` (with a search and a filter) | | | |
| Recipe `/recipe/…` (catalog) | | | |
| Recipe, own copy, with notes | | | |
| Cooking mode (open it, then scan) | | | |
| New private recipe `/recipe/new` | | | |
| Edit recipe | | | |
| Scan `/recipe/new/scan` (choose and review stages) | | | |
| Library `/library` | | | |
| Delete recipes `/library/delete?…` | | | |
| Profile `/profile` | | | |
| Delete account `/profile/delete` | | | |
| Sign up, Log in, Forgot password | | | |
| Help `/help` | | | |
| Admin console `/admin` | | | |
| Catalog curation, edit, remove | | | |
| Import by URL and preview | | | |
| Page not found (any wrong address) | | | |

Repeat a few pages with another palette and in dark mode (Windows: Settings → Personalization → Colors → Choose your mode → Dark).

## 2. Keyboard only

Put the mouse away. Use Tab, Shift+Tab, Enter, Space, the arrow keys (radio buttons, selects, cooking steps), and Escape. Check that focus is always visible, nothing traps it, and the order makes sense.

| Use case | Steps | Works? | Notes |
| --- | --- | --- | --- |
| Skip link | Tab once on any page, Enter: focus jumps past the header | | |
| UC-1 Search | Search, set a cuisine, tick a tag, Apply, Remove a filter, next page | | |
| UC-2 Save a copy | Open a result, Save a Copy, Edit recipe, save | | |
| UC-3 Private recipe | New private recipe: add and remove an ingredient, move a step, save with a missing title (focus goes to Title), then save | | |
| UC-4 Scan | Choose a file, review, fix a field, save | | |
| UC-5 Delete | Tick two recipes in the Library, Delete selected, confirm | | |
| UC-6 Admin | Search accounts, scroll the table with arrow keys, Disable…, Cancel | | |
| UC-7 Profile | Change username with a wrong password (focus goes to Current password), save unit preference | | |
| UC-8 Sign up | Submit empty (focus goes to Username) | | |
| UC-9 Log in, log out | | | |
| UC-10 Library | Search, sort, tag filter | | |
| UC-11 Curation | Edit a catalog recipe, save | | |
| UC-12 Import | Paste an address, preview, discard | | |
| UC-13 Cooking mode | Open, ← and →, open ingredients, change servings, Escape (focus back on Cooking Mode) | | |
| Footer | Change the palette with the keyboard | | |

## 3. Phones: 320 px (NFR-23)

In Chrome DevTools, click the phone icon (Toggle device toolbar), choose **Responsive**, and set the width to **320**. Scroll each page from the list in section 1: nothing should need sideways scrolling, except the admin accounts table, which scrolls inside its own box (allowed for data tables).

| Done | Pages with a problem | Notes |
| --- | --- | --- |
| | | |

## 4. Browsers (NFR-30)

The latest two major versions of each. Write the version you used (in the browser's About page). Walk through UC-1, UC-2, UC-3, UC-13, and the scan page in each.

| Browser | Version | Desktop | Mobile | Notes |
| --- | --- | --- | --- | --- |
| Chrome | | | | |
| Chrome (previous version) | | | | |
| Firefox | | | | |
| Firefox (previous version) | | | | |
| Safari | | | | |
| Safari (previous version) | | | | |

Safari needs a Mac, iPhone, or iPad. If neither of us has one, say so in the report; Playwright's WebKit (`npx playwright install webkit`) is the closest stand-in on Windows, but it isn't Safari. Older versions: Chrome and Firefox keep previous versions available for testing (Firefox "ESR", Chrome "Chrome for Testing").

Things that differ between browsers here: the screen staying on in cooking mode (Wake Lock: Safari only from 16.4; older ones show the notice instead), the cooking dialog, file pickers on the scan and photo fields, and the date shown in the Library.

## 5. Feedback and errors (NFR-19, NFR-24)

| Check | Result | Notes |
| --- | --- | --- |
| Every button that saves or deletes shows a message afterwards | | |
| Wrong password, duplicate email, too-short password: message says what, why, and what to do | | |
| Photo over 10 MB, or a .txt renamed to .jpg | | |
| Scan a blank page | | |
| A wrong address (e.g. `/recipe/nothing`) shows "Recipe not found" | | |
| A made-up address (e.g. `/nope`) shows "Page not found" | | |
