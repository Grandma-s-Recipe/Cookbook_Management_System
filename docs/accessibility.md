# Accessibility, phones, and browsers: results

Record for the Final issue covering NFR-19, NFR-21, NFR-22, NFR-23, NFR-24, and NFR-30. Checked on 2026-12-06 on the live site, <https://forkful-recipe-manager.vercel.app>, from a Windows laptop and an Android phone.

## Summary

| Requirement | Result |
| --- | --- |
| NFR-22 WCAG 2.1 AA | Lighthouse accessibility **100** on all five pages checked; keyboard-only and screen-reader checks passed; all palette colors checked for contrast (decision 34) |
| NFR-23 320 px | No sideways scrolling at 320 px; pages reflow when zoomed |
| NFR-30 browsers | Chrome and Firefox (current versions) on Windows and Android. **Not tested:** Safari (no Apple device) and the previous major versions |
| NFR-19 feedback | Every save, delete, and change ends in a message or an error |
| NFR-24 errors | Messages state the problem, cause, and action; unexpected failures show "This page couldn’t be loaded" with Try again |
| NFR-21 save a copy | **2 clicks** from search results for a logged-in user: the recipe’s title, then Save a Copy |

## 1. Lighthouse (Chrome 158, Lighthouse 13.5, desktop)

| Page | Accessibility | Performance | Best practices | SEO |
| --- | --- | --- | --- | --- |
| Home `/` | 100 | 100 | 96 | 100 |
| Search `/catalog` | 100 | 76 | 96 | 100 |
| Recipe (a saved copy with a photo) | 100 | 100 | 96 | 91 |
| New private recipe `/recipe/new` | 100 | 100 | 96 | 100 |
| Library `/library` | 100 | 76 | 96 | 100 |

Lighthouse lists 10 "items to manually check" on each page (focus order, visible focus, and the like); the keyboard and screen-reader checks below cover them.

Other findings, left for the "Pages load quickly" issue:

- **Layout shift** on Search (0.915) and Library (0.781): the whole main area moves when the results replace the "Loading…" line. This causes the 76 performance scores.
- **"Browser errors were logged to the console"** on every page (best practices 96): the site has no favicon, so the browser’s request for `/favicon.ico` gets a 404.
- **No meta description** on recipe pages (SEO 91).

## 2. Keyboard only (Chrome, Windows)

Tab and Shift+Tab reach every link, button, and field in a sensible order, with a visible focus outline; the arrow keys work in radio groups, selects, the scrollable admin table, and cooking mode; nothing traps focus. After a failed form submit, focus lands on the field with the problem.

What the code does to support this:

- Every field has a visible label; error messages are linked to their field, so screen readers read both.
- In the recipe form, after Add, Remove, Up, or Down on an ingredient or step, focus goes to a sensible field or button instead of the top of the page. The same after keeping or removing a photo.
- Each scan stage (reading, failed, review) moves focus to its main message.
- Cooking mode is a modal dialog: Escape exits, step changes are announced, and focus returns to the Cooking Mode button afterwards.

## 3. Screen reader

Windows Narrator, used with clicks and with Tab and Shift+Tab: page titles, headings, fields, and messages were read correctly.

## 4. Narrow screens and zoom (NFR-23)

Chrome DevTools at 320 px wide, and Chrome on the Android phone: no page needed sideways scrolling. The admin accounts table scrolls inside its own box on narrow screens, which WCAG allows for data tables. Zooming in on the laptop reflowed the pages without sideways scrolling.

## 5. Browsers (NFR-30)

| Browser | Windows laptop | Android phone |
| --- | --- | --- |
| Chrome (current) | Works | Works |
| Firefox (current) | Works | Works |
| Chrome, Firefox (previous version) | Not tested | Not tested |
| Safari (current and previous) | Not available | Not available |

Checked in each: search, opening a recipe, saving a copy, cooking mode, and adding photos and scans (file picker and camera on the phone).

Safari needs a Mac, iPhone, or iPad, which the team doesn’t have. The closest stand-in on Windows is Playwright’s WebKit (`npx playwright install webkit`, then `npx playwright open --browser=webkit <address>`), the engine Safari is built on; it wasn’t used.

## 6. Feedback and errors (NFR-19, NFR-24)

- Saves, deletes, and profile changes all end in a confirmation ("Saved to your Library", "2 recipes were deleted", …) or an error message.
- Form errors name the problem and what to do (e.g. "That password is too short. Passwords need at least 8 characters. Choose a longer one.").
- Unexpected failures show "This page couldn’t be loaded" with the likely cause and a Try again button; unknown addresses show "Page not found"; missing recipes show "Recipe not found".
