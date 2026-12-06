/** @jest-environment node */
// Import by URL from start to finish (UC-12 · REQ-12.1–12.8 · BR-3 · NFR-27), with
// the web faked: no real site is contacted. The address look-up always answers
// 203.0.113.10 (an address reserved for documentation), and fetch() answers from
// the made-up site below.
//
// Needs the three DATABASE_URL_TEST… variables (see README → Testing) and
// db/schema.sql run on the test branch. Users are named imptest_…; catalog
// recipes and imports from the made-up site are deleted at the end.

import { randomBytes } from 'node:crypto'
import { getCatalogRecipe, parseCatalogQuery, searchCatalog } from '../src/lib/catalog'
import { listFailedImports } from '../src/lib/curation'
import { appDb, catalogWriteDb } from '../src/lib/db'
import { confirmImport, discardImport, getImport, startImport } from '../src/lib/import/service'

jest.mock('node:dns/promises', () => ({ lookup: jest.fn(async () => [{ address: '203.0.113.10', family: 4 }]) }))

const APP = process.env.DATABASE_URL_TEST
const READ = process.env.DATABASE_URL_TEST_CATALOG_READ
const WRITE = process.env.DATABASE_URL_TEST_CATALOG_WRITE
if (APP && READ && WRITE) {
  for (const [test, real] of [
    [APP, process.env.DATABASE_URL_APP],
    [READ, process.env.DATABASE_URL_CATALOG_READ],
    [WRITE, process.env.DATABASE_URL_CATALOG_WRITE],
  ]) {
    if (real && new URL(real).host === new URL(test!).host) {
      throw new Error('A DATABASE_URL_TEST… variable has the same host as the real one. Use the Neon test branch.')
    }
  }
  process.env.DATABASE_URL_APP = APP
  process.env.DATABASE_URL_CATALOG_READ = READ
  process.env.DATABASE_URL_CATALOG_WRITE = WRITE
}

const SITE = 'https://forkful-import-test.net'
const RUN = randomBytes(3).toString('hex') // keeps addresses and titles unique per run
const USERS = 'imptest_'

function recipePage(title: string): string {
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', name: 'Fake Kitchen' },
      {
        '@type': 'Recipe',
        name: title,
        image: `${SITE}/photo.jpg`,
        recipeYield: '4 servings',
        cookTime: 'PT25M',
        recipeIngredient: ['2 cups flour', '1 egg', 'a pinch of nutmeg'],
        recipeInstructions: [{ '@type': 'HowToStep', text: 'Mix.' }, { '@type': 'HowToStep', text: 'Bake 25 minutes.' }],
      },
    ],
  }
  return `<html><head><meta property="og:site_name" content="Fake Kitchen"><script type="application/ld+json">${JSON.stringify(data)}</script></head><body></body></html>`
}

const requested: string[] = []
let siteDown = false
// The Neon driver talks to the database with fetch() too, so only requests to the
// made-up site are faked; everything else goes to the real fetch.
const realFetch = global.fetch

function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input instanceof Request ? input.url : input))
  if (url.origin !== SITE) return realFetch(input, init)
  requested.push(url.pathname)
  if (siteDown) return Promise.reject(new TypeError('fetch failed'))
  const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } })
  switch (url.pathname) {
    case '/robots.txt':
      return Promise.resolve(new Response('User-agent: *\nDisallow: /private/\n', { headers: { 'content-type': 'text/plain' } }))
    case '/blog/no-markup':
      return Promise.resolve(html('<html><body><h1>Ten soups we love</h1></body></html>'))
    case '/moved':
      return Promise.resolve(new Response(null, { status: 301, headers: { location: `/recipes/moved-${RUN}` } }))
    default:
      if (url.pathname.startsWith('/recipes/')) return Promise.resolve(html(recipePage(`Importtest ${url.pathname.split('/').pop()}`)))
      return Promise.resolve(html('Not found', 404))
  }
}

;(APP && READ && WRITE ? describe : describe.skip)('Import by URL (needs the three DATABASE_URL_TEST… variables)', () => {
  let admin: string

  beforeAll(async () => {
    global.fetch = jest.fn(fakeFetch) as typeof fetch
    await appDb()`delete from app.users where left(username, ${USERS.length}) = ${USERS}`
    const [row] = await appDb()`
      insert into app.users (username, email, password_hash, is_verified, age_confirmed_at, role)
      values (${USERS + RUN}, ${`${USERS}${RUN}@example.test`}, 'not-a-real-hash', true, now(), 'admin')
      returning user_id`
    admin = row.user_id
  })

  beforeEach(() => {
    requested.length = 0
    siteDown = false
  })

  afterAll(async () => {
    global.fetch = realFetch
    await appDb()`delete from app.catalog_import where starts_with(url, ${SITE})`
    await catalogWriteDb()`delete from catalog.recipe where starts_with(source_url, ${SITE})`
    await appDb()`delete from app.users where left(username, ${USERS.length}) = ${USERS}`
  })

  test('preview, confirm, and the recipe is searchable at once, without the photo (REQ-12.1, 12.4, 12.5, 12.7)', async () => {
    const start = await startImport(admin, `${SITE}/recipes/soup-${RUN}?utm_source=test`)
    expect(start.kind).toBe('preview')
    if (start.kind !== 'preview') return
    expect(requested).toEqual(['/robots.txt', `/recipes/soup-${RUN}`]) // robots.txt first, then one page (BR-3)

    const pending = (await getImport(start.importId))!
    expect(pending).toMatchObject({ status: 'pending', url: `${SITE}/recipes/soup-${RUN}` })
    expect(pending.parsed).toMatchObject({ sourceSite: 'Fake Kitchen', hadPhoto: true, input: { title: `Importtest soup-${RUN}`, servings: 4, cookMinutes: 25 } })
    expect((await searchCatalog(parseCatalogQuery({ q: `soup-${RUN}` }))).results).toHaveLength(0) // nothing added before confirming

    const added = await confirmImport(start.importId)
    expect(added.ok).toBe(true)
    if (!added.ok) return
    const recipe = (await getCatalogRecipe(added.catalogId))!
    expect(recipe).toMatchObject({ title: `Importtest soup-${RUN}`, photo: null, source: { site: 'Fake Kitchen', url: `${SITE}/recipes/soup-${RUN}` } })
    expect(recipe.ingredients.map((i) => [i.quantity === null ? null : Number(i.quantity), i.unit, i.name])).toEqual([
      [2, 'cup', 'flour'],
      [1, null, 'egg'],
      [null, null, 'a pinch of nutmeg'],
    ])
    const found = await searchCatalog(parseCatalogQuery({ q: `soup-${RUN}` }))
    expect(found.results.map((r) => r.catalogId)).toContain(added.catalogId)
    expect((await getImport(start.importId))!).toMatchObject({ status: 'imported', catalogId: added.catalogId })
  })

  test('an address already in the catalog shows the existing entry instead (REQ-12.3, A3)', async () => {
    const first = await startImport(admin, `${SITE}/recipes/twice-${RUN}`)
    if (first.kind !== 'preview') throw new Error(`expected a preview, got ${first.kind}`)
    const added = await confirmImport(first.importId)
    const again = await startImport(admin, `${SITE}/recipes/twice-${RUN}#comments`)
    expect(again).toMatchObject({ kind: 'existing', title: `Importtest twice-${RUN}` })
    if (added.ok && again.kind === 'existing') expect(again.catalogId).toBe(added.catalogId)
    expect(requested.filter((p) => p.startsWith('/recipes/'))).toHaveLength(1) // not fetched the second time
  })

  test('robots.txt that disallows the page stops the import before the page is fetched (REQ-12.2, BR-3, A2)', async () => {
    const result = await startImport(admin, `${SITE}/private/secret-${RUN}`)
    expect(result).toMatchObject({ kind: 'refused', message: expect.stringContaining('robots.txt') })
    expect(requested).toEqual(['/robots.txt'])
    const [row] = await appDb()`select status from app.catalog_import where url = ${`${SITE}/private/secret-${RUN}`}`
    expect(row.status).toBe('rejected')
  })

  test('a page without Recipe markup fails, and shows on the curation dashboard (REQ-12.6, REQ-11.1, A1)', async () => {
    const result = await startImport(admin, `${SITE}/blog/no-markup?run=${RUN}`)
    expect(result).toMatchObject({ kind: 'refused', message: expect.stringContaining('schema.org Recipe') })
    expect((await listFailedImports()).some((i) => i.url === `${SITE}/blog/no-markup?run=${RUN}`)).toBe(true)
  })

  test('a redirect is followed and checked like the original address', async () => {
    const result = await startImport(admin, `${SITE}/moved?run=${RUN}`)
    expect(result.kind).toBe('preview')
    expect(requested).toEqual(['/robots.txt', '/moved', `/recipes/moved-${RUN}`])
  })

  test('a discarded preview adds nothing and can’t be confirmed later (A4)', async () => {
    const start = await startImport(admin, `${SITE}/recipes/discard-${RUN}`)
    if (start.kind !== 'preview') throw new Error(`expected a preview, got ${start.kind}`)
    await expect(discardImport(start.importId)).resolves.toBe(true)
    await expect(confirmImport(start.importId)).resolves.toEqual({ ok: false, reason: 'not-pending' })
    expect((await getImport(start.importId))!.status).toBe('rejected')
  })

  test('a site that’s down gives a recorded, explained failure, and nothing else breaks (NFR-27)', async () => {
    siteDown = true
    const result = await startImport(admin, `${SITE}/recipes/down-${RUN}`)
    expect(result).toMatchObject({ kind: 'refused', message: expect.stringContaining('couldn’t be reached') })
    siteDown = false
    expect((await listFailedImports()).some((i) => i.url === `${SITE}/recipes/down-${RUN}`)).toBe(true)
  })

  test('malformed addresses are refused without fetching or recording anything (A1)', async () => {
    await expect(startImport(admin, 'not a url')).resolves.toMatchObject({ kind: 'invalid' })
    expect(requested).toEqual([])
  })
})