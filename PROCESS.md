# Forkful development process

How the two of us plan, build, test, and ship Forkful. Keep this short and change it whenever the way we work changes.

## Team

| Member | Main areas | Backup for |
| --- | --- | --- |
| Melissa W | database, auth, accounts, admin, import | OCR, library, cooking mode |
| Kel K | catalog UI, Library, OCR, units, cooking mode | database, accounts, import |

Either of us can work anywhere in the code. "Main area" just says who decides when we disagree, and who reviews first.

## Source of truth

- **What to build:** `docs/Forkful_SRS.pdf` (SRS v1.6; the Word source is kept outside the repo)
- **Progress (what's planned, in progress, done):** the project board
- **List of every REQ, NFR, and BR:** `docs/requirements.md`
- **Why we chose something:** `docs/decisions.md`

If the code needs to differ from the SRS, update the SRS (and add a revision history row) or note the difference in `decisions.md`. Don't let the two quietly drift apart.

## Planning

- Work is split by **feature** (the SRS §4 sections), not by layer, so each of us can take a feature from database to UI.
- Build in priority order: High features first, then Medium, then Low.

### Project board

We track work on the project board, which has three columns:

| Column | Means |
| --- | --- |
| **Backlog** | Planned, not started. Ordered with the most important at the top. |
| **In progress** | Someone is working on it now. Every card here has an assignee. |
| **Done** | Pushed to `main` and working on the deployed site. |

Rules:

- **One card per task:** usually one feature, or a few related requirements. Put the requirement IDs in the title or description (`Save a Copy, REQ-2.1 to 2.5`).
- **Assign yourself** before moving a card to In progress.
- **Limit work in progress** to two cards each, so work gets finished rather than half-started.
- **Bugs go on the board too.** Put them at the top of Backlog if they block something.
- **Close the issue from the commit** by writing `Closes #<issue>` in the commit message. The issue closes, and its card moves to Done, when that commit reaches `main`. Check the change works on the deployed site afterwards. If an issue was finished over several commits, close it by hand with a short comment saying what was done.
- At the weekly check-in, review the board together, reorder the Backlog, and pick what's next.

Use `requirements.md` to look up the requirement IDs for a card. The board is the only place progress is tracked.

### Suggested build order

1. Database schema, seed catalog, and deployment working end to end
2. Account creation, email verification, login (§4.8, §4.9)
3. Catalog browse and search (§4.1)
4. Save and edit a copy (§4.2), Library (§4.10), delete (§4.5)
5. Add a private recipe (§4.3), then OCR scan (§4.4)
6. Servings scaling and unit conversion (§4.1, REQ-1.11 to 1.16)
7. Profile and account deletion (§4.7), admin accounts (§4.6)
8. Import by URL (§4.12) and catalog curation (§4.11)
9. Cooking mode (§4.13)

## Working on `main`

We push straight to `main`; there are no feature branches or pull requests. `main` must stay deployable, because Vercel deploys every push to the live site.

Before every push:

1. `npm test` passes (it runs the test files one at a time; don't use plain `npx jest` for the whole suite).
2. `npm run lint` has no errors.
3. `npm run build` succeeds. Vercel builds from GitHub, so a file deleted or renamed only on your computer still breaks the deploy. Use `git add -A` so deletions and renames are committed too.
4. If the change touches `db/schema.sql`, run it on the Neon **test** branch first, run the tests, then run it on **main** before pushing the code that needs it.

After pushing, check the deployment shows **Ready** on Vercel and try the change on the live site.

## Commits

- Write short messages in the present tense: `Add servings control to recipe page`
- Mention requirement IDs when they apply: `Block Save a Copy at 100 recipes (REQ-2.7)`
- Put `Closes #<issue>` in the commit that finishes an issue.
- Commit small and often. Never commit `.env.local`, `.env.test.local`, or any secret.

## Checking each change

There's no pull request to review, so check each change yourself before pushing, and tell the other person on Discord what went in so they can look it over afterwards. CI (`ci.yml`) runs lint and the Jest tests on every push; fix a red build straight away.

Checks:

- Does it do what the requirement says, including the alternative flows in the use case?
- Are there tests for the new logic?
- Do error messages follow the format: problem, cause, suggested action (NFR-24)?
- Does it ever let one user see another user's recipes (NFR-13, NFR-17)?

## Definition of done

A requirement is done when:

- The code is pushed to `main` and works on the deployed site
- There's a Jest test for it, or a note on the card saying how it was checked by hand
- Its card is in **Done** on the project board
- The docs are updated, if the work changed setup, environment variables, or a decision

## Testing

- Tests go in `tests/`, named after what they test (`units.test.ts`, `library.test.ts`).
- Run `npm test` before pushing.
- Aim for at least 70% coverage on `src/lib` (NFR-28). Check with `npm run test:coverage`.
- Before each milestone, click through every use case on the deployed site on a phone and on a desktop browser.

## Communication

- Day-to-day: Discord
- Weekly check-in: Sunday, 8 p.m. Go through the project board: what got done, what's next, and anything blocking.
- If you're stuck for more than an hour, ask the other person.

## Releases and milestones

| Milestone | Target date | Finished | Contents |
| --- | --- | --- | --- |
| _M1: Skeleton_ | 11/13/2026 | Done | Deployed app, schema, seed catalog, accounts |
| _M2: Core_ | 11/20/2026 | Done | Catalog, save a copy, Library, private recipes |
| _M3: Complete_ | 11/27/2026 | 12/5/2026 | OCR, scaling and units, admin, import, cooking mode |
| _Final_ | 12/4/2026 | 12/6/2026 (`v1.0`) | Site style, accessibility, speed, help and Admin Guide, tests, SRS v1.6, release and demo |

Tag each milestone on `main`: `git tag v0.1 && git push --tags`.

## Free-tier checks

Everything runs on free plans, so once a month check the usage pages for Vercel, Neon, Vercel Blob, and Brevo. If any of them is close to its limit, see the alternatives in SRS §6.1 and `docs/decisions.md` (“If a free plan changes”).

## AI use

Record any AI help (code, docs, tests) the same way as in SRS Appendix D.3: what it was used for, and whether the work was human-written, AI-assisted, or AI-drafted and reviewed. Review and test AI-written code like any other code before merging.
