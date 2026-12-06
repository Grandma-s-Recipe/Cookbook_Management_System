/** @jest-environment node */
// Catalog curation (UC-11 · REQ-11.1–11.3 · BR-6, BR-7, BR-12).
//
// The form checks always run. The database parts need all three test-branch
// connections in .env.test.local: DATABASE_URL_TEST (forkful_app),
// DATABASE_URL_TEST_CATALOG_READ (catalog_reader), and the new
// DATABASE_URL_TEST_CATALOG_WRITE (catalog_writer), plus db/schema.sql run on
// the test branch. They add catalog recipes with source addresses starting
// "forkful-team:curtest-" and users named curtest_…, and delete both at the end.

import { randomBytes, randomUUID } from 'node:crypto'
import { getCatalogRecipe } from '../src/lib/catalog'
import {
  dismissImport,
  findCatalogRecipes,
  getCatalogRecipeForCuration,
  listFailedImports,
  listFlaggedRecipes,
  parseCatalogExtras,
  removeCatalogRecipe,
  restoreCatalogRecipe,
  updateCatalogRecipe,
} from '../src/lib/curation'
import { appDb, catalogWriteDb } from '../src/lib/db'
import { getOwnRecipe, saveCopy } from '../src/lib/library'
import { inputFromRecipe } from '../src/lib/recipes/form'

// --- The catalog-only fields (BR-8, BR-12) --------------------------------------------------

describe('catalog fields on the edit form', () => {
  const fields = (over: Partial<Record<'sourceSite' | 'sourceUrl' | 'status' | 'photoCredit' | 'flag', string>> = {}) => ({
    sourceSite: 'Forkful Team',
    sourceUrl: 'forkful-team:pancakes',
    status: 'active',
    photoCredit: '',
    flag: '',
    ...over,
  })

  test('accepts our own and web sources, and trims everything', () => {
    expect(parseCatalogExtras(fields(), false)).toEqual({
      ok: true,
      extras: { sourceSite: 'Forkful Team', sourceUrl: 'forkful-team:pancakes', status: 'active', photoCredit: null, flag: null },
    })
    expect(parseCatalogExtras(fields({ sourceUrl: ' https://recipes.example.test/soup ', flag: ' check salt ' }), false)).toMatchObject({
      ok: true,
      extras: { sourceUrl: 'https://recipes.example.test/soup', flag: 'check salt' },
    })
  })

  test.each([
    [{ sourceSite: '  ' }, 'sourceSite'],
    [{ sourceUrl: 'not a web address' }, 'sourceUrl'],
    [{ sourceUrl: 'javascript:alert(1)' }, 'sourceUrl'],
    [{ status: 'removed' }, 'status'], // removing has its own confirmation page
    [{ flag: 'x'.repeat(301) }, 'flag'],
  ])('refuses %p', (over, field) => {
    const result = parseCatalogExtras(fields(over), false)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(Object.keys(result.errors)).toEqual([field])
  })

  test('a photo needs its owner or license recorded (BR-12); without a photo, any credit is dropped', () => {
    const missing = parseCatalogExtras(fields(), true)
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.errors.photoCredit).toMatch(/BR-12/)
    expect(parseCatalogExtras(fields({ photoCredit: 'Photo by our team' }), true)).toMatchObject({ ok: true, extras: { photoCredit: 'Photo by our team' } })
    expect(parseCatalogExtras(fields({ photoCredit: 'Photo by our team' }), false)).toMatchObject({ ok: true, extras: { photoCredit: null } })
  })
})

// --- Database parts ------------------------------------------------------------------------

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

const SOURCE = 'forkful-team:curtest-'
const USERS = 'curtest_'
const HOST = 'https://store.blob.test' // made up; nothing is fetched or deleted

/** A catalog recipe straight into the test branch, as the seed would add it. */
async function addCatalogRecipe(opts: { title?: string; steps?: string[]; photo?: boolean; extra?: object } = {}): Promise<string> {
  const id = randomUUID()
  const sql = catalogWriteDb()
  const steps = opts.steps ?? ['Mix.', 'Cook.']
  await sql.transaction([
    sql`insert into catalog.recipe (catalog_id, title, servings, source_url, source_site, photo_path, thumb_path, extra)
        values (${id}, ${opts.title ?? 'Curation Pancakes'}, 4, ${SOURCE + id}, 'Forkful Team',
                ${opts.photo ? `${HOST}/catalog/${id}.webp` : null}, ${opts.photo ? `${HOST}/catalog/${id}-thumb.webp` : null},
                ${JSON.stringify(opts.extra ?? {})}::jsonb)`,
    sql`insert into catalog.recipe_ingredient (catalog_id, position, quantity, unit, name, raw_text)
        values (${id}, 1, 1, 'cup', 'flour', '1 cup flour')`,
    ...(steps.length
      ? [sql`insert into catalog.recipe_step (catalog_id, position, text) select ${id}, x.p, x.t from unnest(${steps.map((_, n) => n + 1)}::int[], ${steps}::text[]) as x(p, t)`]
      : []),
  ])
  return id
}

async function makeUser(): Promise<string> {
  const suffix = randomBytes(4).toString('hex')
  const [row] = await appDb()`
    insert into app.users (username, email, password_hash, is_verified, age_confirmed_at)
    values (${USERS + suffix}, ${`${USERS}${suffix}@example.test`}, 'not-a-real-hash', true, now())
    returning user_id`
  return row.user_id
}

;(APP && READ && WRITE ? describe : describe.skip)('Catalog curation in the database (needs the three DATABASE_URL_TEST… variables)', () => {
  let cook: string

  beforeAll(async () => {
    await catalogWriteDb()`delete from catalog.recipe where starts_with(source_url, ${SOURCE})`
    await appDb()`delete from app.users where left(username, ${USERS.length}) = ${USERS}`
    cook = await makeUser()
  })

  afterAll(async () => {
    await appDb()`delete from app.catalog_import where starts_with(url, ${SOURCE})`
    await appDb()`delete from app.users where left(username, ${USERS.length}) = ${USERS}`
    await catalogWriteDb()`delete from catalog.recipe where starts_with(source_url, ${SOURCE})`
  })

  test('the dashboard lists recipes with problems, and why (REQ-11.1)', async () => {
    const noSteps = await addCatalogRecipe({ steps: [] })
    const uncredited = await addCatalogRecipe({ photo: true })
    const flagged = await addCatalogRecipe({ extra: { flag: 'Source site asked us to remove it' } })
    const fine = await addCatalogRecipe({ photo: true, extra: { photo_credit: 'Photo by our team' } })

    const list = await listFlaggedRecipes()
    const problems = (id: string) => list.find((r) => r.catalogId === id)?.problems
    expect(problems(noSteps)).toEqual(['No steps.'])
    expect(problems(uncredited)).toEqual([expect.stringContaining('BR-12')])
    expect(problems(flagged)).toEqual(['Flagged: Source site asked us to remove it'])
    expect(problems(fine)).toBeUndefined()
  })

  test('failed imports are listed with their address and error until dismissed (REQ-11.1)', async () => {
    const [row] = await appDb()`
      insert into app.catalog_import (url, requested_by, status, error)
      values (${SOURCE + 'import'}, ${cook}, 'failed', 'No schema.org Recipe found on the page.')
      returning import_id`
    expect((await listFailedImports()).find((i) => i.importId === row.import_id)).toMatchObject({
      url: SOURCE + 'import',
      error: 'No schema.org Recipe found on the page.',
    })
    await expect(dismissImport(row.import_id)).resolves.toBe(true)
    expect((await listFailedImports()).some((i) => i.importId === row.import_id)).toBe(false)
    await expect(dismissImport(row.import_id)).resolves.toBe(false)
  })

  test('an admin can edit every field; saved copies stay as they were (REQ-11.2, BR-6)', async () => {
    const id = await addCatalogRecipe({ title: 'Curation Original' })
    const before = (await getCatalogRecipeForCuration(id))!
    expect(before).toMatchObject({ status: 'active', copies: 0, photoCredit: null, flag: null })
    const copyId = await saveCopy(cook, (await getCatalogRecipe(id))!)
    expect((await getCatalogRecipeForCuration(id))!.copies).toBe(1)

    const input = { ...inputFromRecipe(before), title: 'Curation Corrected', servings: 6, tags: ['breakfast'] }
    input.ingredients = [...input.ingredients, { quantity: 2, quantityMax: null, unit: 'tbsp', name: 'sugar', note: null }]
    input.steps = ['Whisk.', 'Fry.', 'Serve.']
    const result = await updateCatalogRecipe(
      id,
      before.version,
      input,
      { sourceSite: 'Our Kitchen', sourceUrl: SOURCE + id, status: 'active', photoCredit: null, flag: 'check timing' },
      { action: 'keep' },
    )
    expect(result).toEqual({ ok: true, unusedPhotoUrls: [] })

    const shown = (await getCatalogRecipe(id))!
    expect(shown).toMatchObject({ title: 'Curation Corrected', servings: 6, tags: ['breakfast'], source: { site: 'Our Kitchen' } })
    expect(shown.ingredients.map((i) => i.rawText)).toEqual(['1 cup flour', '2 tbsp sugar'])
    expect(shown.steps).toEqual(['Whisk.', 'Fry.', 'Serve.'])
    expect((await getCatalogRecipeForCuration(id))!.flag).toBe('check timing')

    const copy = (await getOwnRecipe(cook, copyId))!
    expect(copy.title).toBe('Curation Original') // BR-6: the copy isn't changed
  })

  test('a save based on an old version is refused, and nothing changes (UC-11 A2)', async () => {
    const id = await addCatalogRecipe({ title: 'Curation Race' })
    const opened = (await getCatalogRecipeForCuration(id))!
    const extras = { sourceSite: 'Forkful Team', sourceUrl: SOURCE + id, status: 'active' as const, photoCredit: null, flag: null }
    await expect(updateCatalogRecipe(id, opened.version, { ...inputFromRecipe(opened), title: 'First admin' }, extras, { action: 'keep' })).resolves.toMatchObject({ ok: true })
    await expect(
      updateCatalogRecipe(id, opened.version, { ...inputFromRecipe(opened), title: 'Second admin', steps: ['Only this.'] }, extras, { action: 'keep' }),
    ).resolves.toEqual({ ok: false, reason: 'conflict' })
    const now = (await getCatalogRecipe(id))!
    expect(now.title).toBe('First admin')
    expect(now.steps).toEqual(['Mix.', 'Cook.']) // the second save's steps never went in
  })

  test('two recipes can’t share a source address', async () => {
    const a = await addCatalogRecipe()
    const b = await addCatalogRecipe()
    const opened = (await getCatalogRecipeForCuration(b))!
    await expect(
      updateCatalogRecipe(b, opened.version, inputFromRecipe(opened), { sourceSite: 'Forkful Team', sourceUrl: SOURCE + a, status: 'active', photoCredit: null, flag: null }, { action: 'keep' }),
    ).resolves.toEqual({ ok: false, reason: 'duplicate-url' })
  })

  test('a replaced catalog photo is only freed when no copy can be showing it (decision 28)', async () => {
    const extras = (id: string) => ({ sourceSite: 'Forkful Team', sourceUrl: SOURCE + id, status: 'active' as const, photoCredit: 'Photo by our team', flag: null })
    const newPhoto = (id: string) => ({ action: 'replace' as const, photo: { url: `${HOST}/catalog/${id}-new.webp`, thumbUrl: `${HOST}/catalog/${id}-new-thumb.webp` } })

    const lonely = await addCatalogRecipe({ photo: true })
    const l = (await getCatalogRecipeForCuration(lonely))!
    await expect(updateCatalogRecipe(lonely, l.version, inputFromRecipe(l), extras(lonely), newPhoto(lonely))).resolves.toEqual({
      ok: true,
      unusedPhotoUrls: [l.photo!.url, l.photo!.thumbUrl],
    })

    const shared = await addCatalogRecipe({ photo: true })
    await saveCopy(cook, (await getCatalogRecipe(shared))!)
    const s = (await getCatalogRecipeForCuration(shared))!
    await expect(updateCatalogRecipe(shared, s.version, inputFromRecipe(s), extras(shared), newPhoto(shared))).resolves.toEqual({
      ok: true,
      unusedPhotoUrls: [],
    })
  })

  test('removing hides a recipe from the catalog but keeps saved copies; it can be restored (REQ-11.3, BR-6)', async () => {
    const id = await addCatalogRecipe({ title: 'Curation Leaving' })
    const copyId = await saveCopy(cook, (await getCatalogRecipe(id))!)
    const opened = (await getCatalogRecipeForCuration(id))!

    await expect(removeCatalogRecipe(id, opened.version)).resolves.toEqual({ ok: true })
    await expect(getCatalogRecipe(id)).resolves.toBeNull()
    await expect(getOwnRecipe(cook, copyId)).resolves.toMatchObject({ title: 'Curation Leaving' })
    expect((await findCatalogRecipes('curation leaving')).find((r) => r.catalogId === id)?.status).toBe('removed')
    await expect(removeCatalogRecipe(id, opened.version)).resolves.toEqual({ ok: false, reason: 'missing' })

    await expect(restoreCatalogRecipe(id)).resolves.toBe(true)
    await expect(getCatalogRecipe(id)).resolves.toMatchObject({ title: 'Curation Leaving' })
  })

  test('a recipe marked failed is hidden from the catalog until fixed', async () => {
    const id = await addCatalogRecipe()
    const opened = (await getCatalogRecipeForCuration(id))!
    const extras = { sourceSite: 'Forkful Team', sourceUrl: SOURCE + id, photoCredit: null, flag: null }
    await updateCatalogRecipe(id, opened.version, inputFromRecipe(opened), { ...extras, status: 'failed' }, { action: 'keep' })
    await expect(getCatalogRecipe(id)).resolves.toBeNull()
    expect((await listFlaggedRecipes()).find((r) => r.catalogId === id)?.problems[0]).toMatch(/failed/)
  })
})
