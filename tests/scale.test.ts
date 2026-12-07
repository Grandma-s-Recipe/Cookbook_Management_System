/** @jest-environment node */
// Catalog search with a big catalog, on Neon (NFR-1: 4 seconds with 10,000 recipes;
// NFR-7: the same with 20,000). Uses the site's own search code (searchCatalog) as
// catalog_reader, the role the site uses.
//
// Not part of `npm test`: it adds 20,000 made-up recipes to the Neon test branch, so it
// only runs when asked:
//   $env:SCALE_TEST = "1"; npx jest tests/scale.test.ts; Remove-Item Env:SCALE_TEST
// Needs DATABASE_URL_TEST_CATALOG_READ and DATABASE_URL_TEST_CATALOG_WRITE in
// .env.test.local. The made-up recipes have source addresses starting
// "forkful-scale-test:" and are deleted at the start and the end.

import { getCatalogRecipe, parseCatalogQuery, searchCatalog } from '../src/lib/catalog'
import { catalogDb, catalogWriteDb } from '../src/lib/db'

const READ = process.env.DATABASE_URL_TEST_CATALOG_READ
const WRITE = process.env.DATABASE_URL_TEST_CATALOG_WRITE
const RUN = process.env.SCALE_TEST === '1' && READ && WRITE

if (RUN) {
  for (const [test, real] of [
    [READ, process.env.DATABASE_URL_CATALOG_READ],
    [WRITE, process.env.DATABASE_URL_CATALOG_WRITE],
  ]) {
    if (real && test && new URL(real).host === new URL(test).host) {
      throw new Error('A DATABASE_URL_TEST… variable has the same host as the real one. Use the Neon test branch.')
    }
  }
  process.env.DATABASE_URL_CATALOG_READ = READ
  process.env.DATABASE_URL_CATALOG_WRITE = WRITE
}

const PREFIX = 'forkful-scale-test:'
const LIMIT_MS = 4000 // NFR-1
const RUNS = 5 // each search, after one warm-up

// Searches a visitor might make; parameters as in the /catalog address.
const SEARCHES: [string, Record<string, string | string[]>][] = [
  ['All recipes, newest first', { sort: 'newest' }],
  ['Words, best match', { q: 'chicken soup' }],
  ['Typo in the words', { q: 'chiken cury' }],
  ['One cuisine', { cuisine: 'Italian' }],
  ['Cuisine and a tag', { cuisine: 'Mexican', tag: 'vegetarian' }],
  ['Two tags, title A–Z', { tag: ['quick', 'dinner'], sort: 'title' }],
  ['Words and cuisine, page 3', { q: 'lemon', cuisine: 'Greek', page: '3' }],
  ['Last pages, title A–Z', { sort: 'title', page: '900' }],
]

/** Adds `count` made-up recipes numbered from `from`, all in the database (3 statements). */
async function addRecipes(from: number, count: number) {
  const sql = catalogWriteDb()
  const to = from + count - 1
  await sql`
    insert into catalog.recipe (title, description, cuisine, tags, servings, prep_minutes, cook_minutes, source_url, source_site, parsed_at)
    select
      (array['Smoky','Creamy','Spicy','Lemon','Garlic','Herbed','Crispy','Slow-Cooked','Honey','Roasted','Ginger','Sesame'])[1 + g % 12]
        || ' ' || (array['Chicken','Beef','Pork','Salmon','Tofu','Lentil','Mushroom','Shrimp','Chickpea','Turkey','Potato','Squash','Bean'])[1 + (g / 12) % 13]
        || ' ' || (array['Soup','Curry','Stew','Tacos','Salad','Pie','Bake','Skillet','Noodles','Sandwich','Pasta','Bowl','Casserole'])[1 + (g / 156) % 13],
      (array['A weeknight favorite that comes together in one pan.',
             'Warm and filling, good for cold evenings and easy to double.',
             'Bright and fresh, with plenty of herbs and a squeeze of lemon.',
             'A family recipe made the slow way, worth the wait.',
             'Quick to make and good for lunch the next day too.',
             'Simple ingredients, big flavor, and very little washing up.'])[1 + g % 6],
      (array['Italian','Mexican','Greek','Indian','Chinese','Japanese','Thai','French','American','British','Spanish','Korean','Vietnamese','Moroccan','Lebanese'])[1 + g % 15],
      array[(array['quick','dinner','vegetarian','soup','baking','comfort','spicy','healthy','lunch','family'])[1 + g % 10],
            (array['dinner','one-pan','vegan','make-ahead','summer','winter','gluten-free','dairy-free'])[1 + (g / 10) % 8]],
      2 + g % 6, 5 + g % 30, 10 + g % 90,
      ${PREFIX}::text || g, 'Forkful scale test', now() - make_interval(mins => g)
    from generate_series(${from}::int, ${to}::int) g`
  await sql`
    insert into catalog.recipe_ingredient (catalog_id, position, quantity, unit, name, raw_text)
    select r.catalog_id, p, p, 'cup', 'ingredient ' || p, p || ' cup ingredient ' || p
    from catalog.recipe r, generate_series(1, 6) p
    where r.source_url like ${PREFIX + '%'}
      and split_part(r.source_url, ':', 2)::int between ${from}::int and ${to}::int`
  await sql`
    insert into catalog.recipe_step (catalog_id, position, text)
    select r.catalog_id, p, 'Step ' || p || ': cook until done, stirring now and then.'
    from catalog.recipe r, generate_series(1, 4) p
    where r.source_url like ${PREFIX + '%'}
      and split_part(r.source_url, ':', 2)::int between ${from}::int and ${to}::int`
}

async function removeRecipes() {
  await catalogWriteDb()`delete from catalog.recipe where source_url like ${PREFIX + '%'}`
}

async function timed(run: () => Promise<unknown>): Promise<number> {
  const start = performance.now()
  await run()
  return performance.now() - start
}

type Row = { search: string; median: number; slowest: number; found: number }

async function measure(): Promise<Row[]> {
  const rows: Row[] = []
  for (const [name, params] of SEARCHES) {
    const query = parseCatalogQuery(params)
    const first = await searchCatalog(query) // warm-up, also the result count
    const times: number[] = []
    for (let i = 0; i < RUNS; i++) times.push(await timed(() => searchCatalog(query)))
    times.sort((a, b) => a - b)
    rows.push({ search: name, median: Math.round(times[Math.floor(RUNS / 2)]), slowest: Math.round(times[RUNS - 1]), found: first.total })
  }
  return rows
}

function report(title: string, rows: Row[]) {
  const lines = [title, '| Search | Median (ms) | Slowest (ms) | Recipes found |', '| --- | --- | --- | --- |']
  for (const r of rows) lines.push(`| ${r.search} | ${r.median} | ${r.slowest} | ${r.found} |`)
  console.log(lines.join('\n'))
}

;(RUN ? describe : describe.skip)('catalog search at scale (SCALE_TEST=1, needs the test branch)', () => {
  jest.setTimeout(10 * 60_000)

  beforeAll(async () => {
    await removeRecipes()
  })

  afterAll(async () => {
    await removeRecipes()
  })

  test('within 4 seconds with 10,000 and with 20,000 recipes (NFR-1, NFR-7)', async () => {
    const [{ n: seeded }] = await catalogDb()`select count(*)::int as n from catalog.recipe where status = 'active'`

    for (const target of [10_000, 20_000]) {
      const [{ n: now }] = await catalogDb()`select count(*)::int as n from catalog.recipe where status = 'active'`
      const add = target - now
      // In batches, so no single statement runs too long over HTTP.
      for (let from = now - seeded + 1, left = add; left > 0; ) {
        const count = Math.min(left, 5_000)
        await addRecipes(from, count)
        from += count
        left -= count
      }
      const [{ n: total }] = await catalogDb()`select count(*)::int as n from catalog.recipe where status = 'active'`
      expect(total).toBe(target)

      const rows = await measure()

      // Opening one recipe's page reads it with its ingredients and steps.
      const [some] = await catalogDb()`select catalog_id from catalog.recipe where source_url like ${PREFIX + '%'} limit 1`
      const recipeMs = Math.round(await timed(() => getCatalogRecipe(some.catalog_id)))

      const [{ size }] = await catalogDb()`select pg_size_pretty(pg_database_size(current_database())) as size`
      report(`\nNeon test branch, ${total.toLocaleString('en-US')} active recipes (database size ${size}); one recipe with its ingredients and steps: ${recipeMs} ms`, rows)

      for (const r of rows) expect(r.slowest).toBeLessThan(LIMIT_MS)
    }
  })
})
