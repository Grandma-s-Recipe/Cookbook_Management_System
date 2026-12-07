# Performance: results

Record for the Final issue covering NFR-1, NFR-3 to NFR-8. Measured on 2026-12-06 against the live site, [https://forkful-recipe-manager.vercel.app](https://forkful-recipe-manager.vercel.app) (Vercel Hobby, Neon free plan), and the Neon test branch, from a Windows laptop.

## Summary

| Requirement | Limit | Measured | Result |
| --- | --- | --- | --- |
| NFR-1 Search, 10,000 recipes | 4 s | slowest 147 ms | Pass |
| NFR-7 Search, 20,000 recipes | 4 s | slowest 207 ms | Pass |
| NFR-3 Page loads on 5 Mbps | 3 s | largest content shown in 1.8–2.9 s on a slower 1.6 Mbps connection | Pass |
| NFR-4 Save confirmed | 5 s | 452–486 ms | Pass |
| NFR-5 Library of 100 recipes | 2 s | under 2 s (`tests/library.test.ts`, every `npm test` run) | Pass |
| NFR-6 100 users at once | NFR-1 and NFR-3 still met | 13,000 searches in 30 s, 99% answered within 528 ms, no errors | Pass |
| NFR-8 Storage | database 400 MB, photos 800 MB | database 9.2 MB; 59 MB with 20,000 recipes | Pass |

## NFR-1 and NFR-7: search with a big catalog

`tests/scale.test.ts` adds made-up recipes to the Neon test branch (title, description, cuisine, two tags, 6 ingredient lines, 4 steps each) until the catalog holds 10,000, then 20,000, and times eight kinds of search with the site’s own search code, as the read-only role the site uses. Each search ran once to warm up and then five times. The made-up recipes are deleted afterwards. Run it with:

```powershell
$env:SCALE_TEST = "1"; npx jest tests/scale.test.ts; Remove-Item Env:SCALE_TEST
```

Times are from the laptop to Neon (us-east-2) and back, so they include the network.

| Search | 10,000 recipes: median / slowest (ms) | 20,000 recipes: median / slowest (ms) |
| --- | --- | --- |
| All recipes, newest first | 51 / 58 | 65 / 66 |
| Words, best match ("chicken soup") | 71 / 72 | 107 / 108 |
| Typo in the words ("chiken cury") | 65 / 147 | 158 / 207 |
| One cuisine | 43 / 45 | 65 / 101 |
| Cuisine and a tag | 43 / 46 | 55 / 56 |
| Two tags, title A–Z | 46 / 132 | 57 / 59 |
| Words and cuisine, page 3 | 48 / 53 | 60 / 66 |
| Last pages, title A–Z | 52 / 54 | 78 / 82 |

Opening one recipe with its ingredients and steps: 34 ms (10,000) and 38 ms (20,000). Database size: 35 MB and 59 MB.

## NFR-3: page loads

Lighthouse 13.5 in Chrome, **Mobile** mode, which simulates a slow phone: about 1.6 Mbps download, 150 ms round trips, and a processor 4 times slower. That’s about a third of the 5 Mbps in NFR-3, so these times are worse than NFR-3 asks about.

| Page | First content | Largest content | Layout shift | Page weight |
| --- | --- | --- | --- | --- |
| Home | 1.0 s | 2.2 s | 0 | 247 KB |
| Search | 1.0 s | 1.8 s | 0 | 261 KB |
| Recipe (with a photo) | 1.1 s | 2.9 s | 0 | 302 KB |
| Library | 1.0 s | 1.8 s | 0 | 277 KB |

Lists load only thumbnails (at most 20 KB each, REQ-3.7). Changes made for this issue:

- **Layout shift** was 0.92 on Search and 0.78 on Library: the account line in the header arrived a moment late and pushed the page down. It now has its own row of fixed height, and "Loading…" placeholders keep the footer off the screen. Now 0 on every page.
- The recipe photo is fetched first (`fetchPriority="high"`), since it’s the largest thing on the page.
- A site icon, so browsers stop asking for a missing `favicon.ico` (it showed as a console error).

## NFR-4: saves

Chrome DevTools, Network tab, the request sent when Save is clicked:

| Save | Time |
| --- | --- |
| New private recipe | 486 ms |
| Save a copy of a catalog recipe | 452 ms |

## NFR-5: Library of 100 recipes

`tests/library.test.ts` gives a test user 100 recipes (8 ingredients and 5 steps each) on the Neon test branch and checks that loading the Library, and searching it, each take under 2 seconds. It runs with every `npm test`.

## NFR-6: 100 users at once

100 connections searching at the same time for 30 seconds, with [autocannon](https://github.com/mcollina/autocannon):

```powershell
npx autocannon -c 100 -d 30 "https://forkful-recipe-manager.vercel.app/catalog?q=chicken"
```

| Latency | 2.5% | 50% | 97.5% | 99% | Average | Slowest |
| --- | --- | --- | --- | --- | --- | --- |
| ms | 148 | 213 | 376 | 528 | 232 | 1,649 |

About 13,000 searches in 30 seconds (430 a second on average), with no errors. Each is a full search page from the database, so search stays far inside NFR-1 under load; the slowest single answer, 1.6 s, is under the 3 s of NFR-3.

## NFR-8: storage

From the admin console: database **9.2 MB** of the 512 MB free limit (1.8%); photos **0 KB** of 1 GB, measured on 2026-12-06 at 00:22 UTC (before the first photos were added). With 20,000 recipes the database was 59 MB, so even a catalog that large stays far under the 400 MB limit. The admin console warns at 80% of either limit (REQ-6.4).
