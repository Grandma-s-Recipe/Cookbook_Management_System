// Catalog curation service (SRS §4.11 · UC-11 · REQ-11.1–11.3 · BR-6, BR-7, BR-12; decision 31).
//
// Reads use catalog_reader; every change goes through catalog_writer
// (catalogWriteDb), never forkful_app (BR-7, NFR-18). No Next.js APIs here: the
// admin pages and actions check the admin role (REQ-9.6) before calling these.

import { randomUUID } from 'node:crypto'
import { toIngredientLine } from '@/lib/catalog'
import { appDb, catalogDb, catalogWriteDb, isUuid } from '@/lib/db'
import type { PhotoChange } from '@/lib/library'
import { CATALOG_PHOTO_FOLDER, photoFromColumns } from '@/lib/photos/rules'
import type { RecipeInput } from '@/lib/recipes/form'
import { buildRawText } from '@/lib/recipes/ingredients'
import type { RecipeView } from '@/lib/recipes/view'

export type CatalogStatus = 'active' | 'failed' | 'removed'

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505'
}

// --- The dashboard (REQ-11.1) ------------------------------------------------------------

export type FailedImport = { importId: string; url: string; error: string | null; createdAt: string; requestedBy: string | null }

/** Failed imports by URL (§4.12) that haven't been dismissed, newest first. */
export async function listFailedImports(): Promise<FailedImport[]> {
  const rows = await appDb()`
    select i.import_id, i.url, i.error, i.created_at, u.username
    from app.catalog_import i
    left join app.users u on u.user_id = i.requested_by
    where i.status = 'failed' and i.dismissed_at is null
    order by i.created_at desc
    limit 200`
  return rows.map((r) => ({
    importId: r.import_id,
    url: r.url,
    error: r.error,
    createdAt: new Date(r.created_at).toISOString(),
    requestedBy: r.username ?? null,
  }))
}

/** Take a failed import off the dashboard once it's been dealt with. */
export async function dismissImport(importId: string): Promise<boolean> {
  if (!isUuid(importId)) return false
  const rows = await appDb()`
    update app.catalog_import set dismissed_at = now()
    where import_id = ${importId} and status = 'failed' and dismissed_at is null
    returning 1`
  return rows.length > 0
}

export type FlaggedRecipe = { catalogId: string; title: string; sourceUrl: string; status: CatalogStatus; problems: string[] }

/**
 * Catalog recipes that need a look (REQ-11.1): marked failed, flagged by an
 * admin (or later by the import), missing ingredients or steps, with ingredient
 * lines that weren't split, or with a photo whose owner or license isn't
 * recorded (BR-12). Removed recipes aren't listed.
 */
export async function listFlaggedRecipes(): Promise<FlaggedRecipe[]> {
  const rows = await catalogDb()`
    with c as (
      select r.catalog_id, r.title, r.source_url, r.status,
             nullif(trim(r.extra->>'flag'), '') as flag,
             (r.photo_path is not null and coalesce(trim(r.extra->>'photo_credit'), '') = '') as uncredited,
             (select count(*) from catalog.recipe_ingredient i where i.catalog_id = r.catalog_id)::int as ingredients,
             (select count(*) from catalog.recipe_ingredient i where i.catalog_id = r.catalog_id and i.name is null)::int as unsplit,
             (select count(*) from catalog.recipe_step s where s.catalog_id = r.catalog_id)::int as steps
      from catalog.recipe r
      where r.status <> 'removed'
    )
    select * from c
    where status = 'failed' or flag is not null or uncredited or ingredients = 0 or steps = 0 or unsplit > 0
    order by (status = 'failed') desc, title
    limit 500`
  return rows.map((r) => {
    const problems: string[] = []
    if (r.status === 'failed') problems.push('Marked as failed, so it isn’t shown in the catalog.')
    if (r.flag) problems.push(`Flagged: ${r.flag}`)
    if (r.ingredients === 0) problems.push('No ingredients.')
    if (r.steps === 0) problems.push('No steps.')
    if (r.unsplit > 0) {
      problems.push(`${r.unsplit} ingredient ${r.unsplit === 1 ? 'line isn’t' : 'lines aren’t'} split into amount, unit, and name, so ${r.unsplit === 1 ? 'it doesn’t' : 'they don’t'} scale or convert.`)
    }
    if (r.uncredited) problems.push('The photo’s owner or license isn’t recorded (BR-12).')
    return { catalogId: r.catalog_id, title: r.title, sourceUrl: r.source_url, status: r.status, problems }
  })
}

export type CatalogListItem = { catalogId: string; title: string; status: CatalogStatus; sourceSite: string }

/** Any catalog recipe by title, including removed ones (to restore them), for picking one to edit. */
export async function findCatalogRecipes(search: string): Promise<CatalogListItem[]> {
  const like = `%${search.trim().toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  const rows = await catalogDb()`
    select catalog_id, title, status, source_site from catalog.recipe
    where lower(title) like ${like}
    order by title
    limit 50`
  return rows.map((r) => ({ catalogId: r.catalog_id, title: r.title, status: r.status, sourceSite: r.source_site }))
}

// --- One recipe (REQ-11.2) ---------------------------------------------------------------

export type CuratedRecipe = RecipeView & {
  status: CatalogStatus
  version: string // changes with every save; used to spot another admin's change (UC-11 A2)
  photoCredit: string | null
  flag: string | null
  copies: number // saved copies in users' Libraries (UC-11 A1)
}

/** A catalog recipe in any status, with what the curation pages need. */
export async function getCatalogRecipeForCuration(id: string): Promise<CuratedRecipe | null> {
  if (!isUuid(id)) return null
  const sql = catalogDb()
  const [[rows, ingredients, steps], [count]] = await Promise.all([
    sql.transaction([
      sql`
        select catalog_id, title, description, cuisine, tags, servings, prep_minutes, cook_minutes,
               source_site, source_url, photo_path, thumb_path, status, extra, updated_at::text as version
        from catalog.recipe where catalog_id = ${id}`,
      sql`
        select position, quantity, quantity_max, unit, name, note, raw_text
        from catalog.recipe_ingredient where catalog_id = ${id} order by position`,
      sql`select text from catalog.recipe_step where catalog_id = ${id} order by position`,
    ]),
    appDb()`select app.catalog_copy_count(${id}) as copies`,
  ])
  const r = rows[0]
  if (!r) return null
  const extra = (r.extra ?? {}) as { flag?: string; photo_credit?: string }
  return {
    id: r.catalog_id,
    kind: 'catalog',
    title: r.title,
    description: r.description,
    cuisine: r.cuisine,
    servings: r.servings,
    prepMinutes: r.prep_minutes,
    cookMinutes: r.cook_minutes,
    tags: r.tags ?? [],
    notes: null,
    source: { site: r.source_site, url: r.source_url },
    ingredients: ingredients.map(toIngredientLine),
    steps: steps.map((s) => s.text),
    modified: false,
    copyOf: null,
    photo: photoFromColumns(r.photo_path, r.thumb_path),
    status: r.status,
    version: r.version,
    photoCredit: extra.photo_credit?.trim() || null,
    flag: extra.flag?.trim() || null,
    copies: count.copies ?? 0,
  }
}

/** The catalog-only fields of the edit form. */
export type CatalogExtras = {
  sourceSite: string
  sourceUrl: string
  status: 'active' | 'failed'
  photoCredit: string | null
  flag: string | null
}
export type CatalogExtrasErrors = Partial<Record<keyof CatalogExtras, string>>

/**
 * Check the catalog-only fields. `hasPhoto` says whether the recipe will have a
 * photo after saving: then its owner or license must be recorded (BR-12).
 */
export function parseCatalogExtras(
  input: Record<keyof CatalogExtras, string>,
  hasPhoto: boolean,
): { ok: true; extras: CatalogExtras } | { ok: false; errors: CatalogExtrasErrors } {
  const errors: CatalogExtrasErrors = {}
  const sourceSite = input.sourceSite.trim()
  const sourceUrl = input.sourceUrl.trim()
  const photoCredit = input.photoCredit.trim()
  const flag = input.flag.trim()

  if (!sourceSite) errors.sourceSite = 'Enter the source site’s name. It’s shown on every recipe (BR-8).'
  else if (sourceSite.length > 100) errors.sourceSite = 'The source site’s name is too long. Use 100 characters or fewer.'

  let validUrl = false
  try {
    const url = new URL(sourceUrl)
    validUrl = ['http:', 'https:', 'forkful-team:'].includes(url.protocol) && sourceUrl.length <= 2000
  } catch {
    validUrl = false
  }
  if (!validUrl) {
    errors.sourceUrl = 'Enter the recipe’s web address, starting with https:// (or forkful-team: for our own recipes).'
  }

  if (input.status !== 'active' && input.status !== 'failed') errors.status = 'Choose Active or Failed.'
  if (hasPhoto && !photoCredit) {
    errors.photoCredit = 'Record who owns the photo or its license, like “Photo by our team” or “Unsplash License, by Jane Doe” (BR-12).'
  } else if (photoCredit.length > 300) {
    errors.photoCredit = 'The photo credit is too long. Use 300 characters or fewer.'
  }
  if (flag.length > 300) errors.flag = 'The flag note is too long. Use 300 characters or fewer.'

  if (Object.keys(errors).length) return { ok: false, errors }
  return {
    ok: true,
    extras: {
      sourceSite,
      sourceUrl,
      status: input.status as 'active' | 'failed',
      photoCredit: hasPhoto ? photoCredit : null,
      flag: flag || null,
    },
  }
}

export type CurationResult =
  | { ok: true; unusedPhotoUrls: string[] }
  | { ok: false; reason: 'conflict' | 'missing' | 'duplicate-url' }

/** "Someone else saved first" or "it's gone": tell them apart after a failed save. */
async function whyNotSaved(id: string): Promise<'conflict' | 'missing'> {
  const rows = await catalogDb()`select 1 from catalog.recipe where catalog_id = ${id} and status <> 'removed'`
  return rows.length ? 'conflict' : 'missing'
}

/**
 * REQ-11.2: save every field of a catalog recipe, if nobody else has saved it
 * since `version` was read (UC-11 A2). Saved copies aren't touched (BR-6); they
 * show "Original updated" (REQ-2.6). Returns the replaced photo's files to
 * delete, but only when no saved copy can be showing them (decision 28).
 */
export async function updateCatalogRecipe(
  id: string,
  version: string,
  input: RecipeInput,
  extras: CatalogExtras,
  photo: PhotoChange,
): Promise<CurationResult> {
  if (!isUuid(id)) return { ok: false, reason: 'missing' }
  const sql = catalogWriteDb()
  // The Neon HTTP transaction is a fixed list of statements, so the later ones
  // only run if the update saved: it leaves this edit's random marker in `extra`.
  const edit = randomUUID()
  const keep = photo.action === 'keep'
  const next = photo.action === 'replace' ? photo.photo : null
  const lines = input.ingredients.map((i, n) => ({ ...i, position: n + 1, rawText: buildRawText(i) }))

  let results: Record<string, unknown>[][]
  try {
    results = await sql.transaction([
      sql`select photo_path, thumb_path from catalog.recipe where catalog_id = ${id}`,
      sql`
        update catalog.recipe set
          title = ${input.title}, description = ${input.description}, cuisine = ${input.cuisine},
          tags = ${input.tags}::text[], servings = ${input.servings},
          prep_minutes = ${input.prepMinutes}, cook_minutes = ${input.cookMinutes},
          source_site = ${extras.sourceSite}, source_url = ${extras.sourceUrl}, status = ${extras.status},
          photo_path = case when ${keep}::boolean then photo_path else ${next?.url ?? null}::text end,
          thumb_path = case when ${keep}::boolean then thumb_path else ${next?.thumbUrl ?? null}::text end,
          extra = (extra - 'flag' - 'photo_credit' - 'edit')
                  || jsonb_strip_nulls(jsonb_build_object('flag', ${extras.flag}::text, 'photo_credit', ${extras.photoCredit}::text, 'edit', ${edit}::text)),
          updated_at = clock_timestamp()
        where catalog_id = ${id} and updated_at::text = ${version} and status <> 'removed'
        returning 1`,
      sql`delete from catalog.recipe_ingredient where catalog_id = ${id} and exists (select 1 from catalog.recipe where catalog_id = ${id} and extra->>'edit' = ${edit})`,
      sql`
        insert into catalog.recipe_ingredient (catalog_id, position, quantity, quantity_max, unit, name, note, raw_text)
        select ${id}, x.position, x.quantity, x.quantity_max, x.unit, x.name, x.note, x.raw_text
        from unnest(
          ${lines.map((l) => l.position)}::int[],
          ${lines.map((l) => (l.quantity === null ? null : String(l.quantity)))}::numeric[],
          ${lines.map((l) => (l.quantityMax === null ? null : String(l.quantityMax)))}::numeric[],
          ${lines.map((l) => l.unit)}::text[],
          ${lines.map((l) => l.name)}::text[],
          ${lines.map((l) => l.note)}::text[],
          ${lines.map((l) => l.rawText)}::text[]
        ) as x(position, quantity, quantity_max, unit, name, note, raw_text)
        where exists (select 1 from catalog.recipe where catalog_id = ${id} and extra->>'edit' = ${edit})`,
      sql`delete from catalog.recipe_step where catalog_id = ${id} and exists (select 1 from catalog.recipe where catalog_id = ${id} and extra->>'edit' = ${edit})`,
      sql`
        insert into catalog.recipe_step (catalog_id, position, text)
        select ${id}, x.position, x.text
        from unnest(${input.steps.map((_, n) => n + 1)}::int[], ${input.steps}::text[]) as x(position, text)
        where exists (select 1 from catalog.recipe where catalog_id = ${id} and extra->>'edit' = ${edit})`,
    ])
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, reason: 'duplicate-url' } // REQ-12.3: one entry per source URL
    throw err
  }

  const [before, saved] = results
  if (!saved.length) return { ok: false, reason: await whyNotSaved(id) }
  const old = photoFromColumns(before[0]?.photo_path as string | null, before[0]?.thumb_path as string | null)
  if (keep || !old) return { ok: true, unusedPhotoUrls: [] }
  // Copies point at the catalog photo's files; only delete them when there are no copies.
  const [count] = await appDb()`select app.catalog_copy_count(${id}) as copies`
  const ours = [old.url, old.thumbUrl].filter((u) => new URL(u).pathname.replace(/^\/+/, '').startsWith(CATALOG_PHOTO_FOLDER))
  return { ok: true, unusedPhotoUrls: count.copies === 0 ? ours : [] }
}

/**
 * REQ-11.3: take a recipe out of the catalog. It stays in the database as
 * "removed", so saved copies keep working and show "Original no longer
 * available" (BR-6, REQ-2.6); it can be restored. Its photo files are kept.
 */
export async function removeCatalogRecipe(id: string, version: string): Promise<{ ok: true } | { ok: false; reason: 'conflict' | 'missing' }> {
  if (!isUuid(id)) return { ok: false, reason: 'missing' }
  const rows = await catalogWriteDb()`
    update catalog.recipe set status = 'removed', updated_at = clock_timestamp()
    where catalog_id = ${id} and updated_at::text = ${version} and status <> 'removed'
    returning 1`
  return rows.length ? { ok: true } : { ok: false, reason: await whyNotSaved(id) }
}

/** Put a removed recipe back in the catalog. */
export async function restoreCatalogRecipe(id: string): Promise<boolean> {
  if (!isUuid(id)) return false
  const rows = await catalogWriteDb()`
    update catalog.recipe set status = 'active', updated_at = clock_timestamp()
    where catalog_id = ${id} and status = 'removed'
    returning 1`
  return rows.length > 0
}
