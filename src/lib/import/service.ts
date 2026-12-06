// Recipe import by URL (SRS §4.12 · UC-12 · REQ-12.1–12.8 · BR-3, BR-12, NFR-27; decision 32).
//
// Server only, admin only: the admin pages check the role (REQ-9.6) first.
// Every attempt is recorded in app.catalog_import; failed ones show on the
// curation dashboard (REQ-11.1). New recipes go in through catalog_writer (BR-7).
// Nothing here can break the rest of the site: each step has a time limit, and
// errors end as a recorded, explained result (NFR-27).

import { randomUUID } from 'node:crypto'
import { appDb, catalogDb, catalogWriteDb, isUuid } from '@/lib/db'
import { fetchPage, ImportProblem, robotsAllow } from '@/lib/import/fetch'
import { extractRecipeJsonLd, metaContent, pageForbidsReuse, plainText, toImportedRecipe, type ImportedRecipe } from '@/lib/import/recipe'
import { checkImportUrl, siteNameFor } from '@/lib/import/url'
import { buildRawText } from '@/lib/recipes/ingredients'

export type ImportStatus = 'pending' | 'imported' | 'failed' | 'rejected'

export type StartResult =
  | { kind: 'invalid'; message: string } // malformed address: nothing recorded (A1)
  | { kind: 'existing'; catalogId: string; title: string; status: string } // REQ-12.3, A3
  | { kind: 'refused'; message: string } // A1, A2: recorded as failed or rejected
  | { kind: 'preview'; importId: string } // REQ-12.4

async function record(
  adminId: string,
  url: string,
  status: ImportStatus,
  error: string | null,
  parsed: ImportedRecipe | null = null,
): Promise<string> {
  const [row] = await appDb()`
    insert into app.catalog_import (url, requested_by, status, error, parsed)
    values (${url}, ${adminId}, ${status}, ${error}, ${parsed ? JSON.stringify(parsed) : null}::jsonb)
    returning import_id`
  return row.import_id
}

async function findExisting(url: string): Promise<{ catalogId: string; title: string; status: string } | null> {
  const [row] = await catalogDb()`select catalog_id, title, status from catalog.recipe where source_url = ${url}`
  return row ? { catalogId: row.catalog_id, title: row.title, status: row.status } : null
}

/**
 * UC-12 steps 2–5: check the address (format, duplicates, robots.txt), fetch
 * the page once, read its schema.org Recipe, and keep the result as a preview.
 */
export async function startImport(adminId: string, urlText: string): Promise<StartResult> {
  const checked = checkImportUrl(urlText)
  if (!checked.ok) return { kind: 'invalid', message: checked.error }
  const url = checked.url

  const existing = await findExisting(url)
  if (existing) return { kind: 'existing', ...existing }

  try {
    // BR-3: the site's robots.txt first; only then the page itself.
    if (!(await robotsAllow(url))) {
      throw new ImportProblem('The site’s robots.txt doesn’t allow automated reading of this page, so it wasn’t fetched (BR-3).', 'rejected')
    }
    const page = await fetchPage(url)
    const finalHost = new URL(page.finalUrl).hostname
    if (finalHost !== checked.host && !(await robotsAllow(page.finalUrl))) {
      throw new ImportProblem(`The page moved to ${finalHost}, whose robots.txt doesn’t allow automated reading (BR-3).`, 'rejected')
    }
    if (pageForbidsReuse(page.html, page.robotsHeader)) {
      throw new ImportProblem('The page asks not to be reused (a “noai” robots rule), so it wasn’t imported (BR-3).', 'rejected')
    }
    const json = extractRecipeJsonLd(page.html)
    if (!json) {
      throw new ImportProblem('The page has no schema.org Recipe markup, so it isn’t treated as a recipe page (REQ-12.6).', 'failed')
    }
    const publisher = json.publisher && typeof json.publisher === 'object' ? plainText((json.publisher as { name?: unknown }).name) : ''
    const site = siteNameFor(checked.host, metaContent(page.html, 'og:site_name') ?? (publisher || null))
    const imported = toImportedRecipe(json, url, site)
    if (!imported.ok) throw new ImportProblem(imported.error, 'failed')
    return { kind: 'preview', importId: await record(adminId, url, 'pending', null, imported.recipe) }
  } catch (err) {
    const problem =
      err instanceof ImportProblem ? err : new ImportProblem('Something went wrong reading the page. Try again later.', 'failed')
    if (!(err instanceof ImportProblem)) console.error('Import failed unexpectedly:', err)
    try {
      await record(adminId, url, problem.kind, problem.message)
    } catch (recordErr) {
      console.error('Recording a failed import failed:', recordErr)
    }
    return { kind: 'refused', message: problem.message }
  }
}

export type ImportRow = {
  importId: string
  url: string
  status: ImportStatus
  error: string | null
  parsed: ImportedRecipe | null
  catalogId: string | null
  createdAt: string
  requestedBy: string | null
}

function toRow(r: Record<string, unknown>): ImportRow {
  return {
    importId: r.import_id as string,
    url: r.url as string,
    status: r.status as ImportStatus,
    error: (r.error as string | null) ?? null,
    parsed: (r.parsed as ImportedRecipe | null) ?? null,
    catalogId: (r.catalog_id as string | null) ?? null,
    createdAt: new Date(r.created_at as string).toISOString(),
    requestedBy: (r.username as string | null) ?? null,
  }
}

export async function getImport(importId: string): Promise<ImportRow | null> {
  if (!isUuid(importId)) return null
  const [row] = await appDb()`
    select i.*, u.username from app.catalog_import i
    left join app.users u on u.user_id = i.requested_by
    where i.import_id = ${importId}`
  return row ? toRow(row) : null
}

/** The latest imports, for the import page. */
export async function listRecentImports(limit = 20): Promise<ImportRow[]> {
  const rows = await appDb()`
    select i.import_id, i.url, i.status, i.error, i.catalog_id, i.created_at, u.username
    from app.catalog_import i
    left join app.users u on u.user_id = i.requested_by
    order by i.created_at desc
    limit ${limit}`
  return rows.map((r) => toRow({ ...r, parsed: null }))
}

export type ConfirmResult =
  | { ok: true; catalogId: string }
  | { ok: false; reason: 'missing' | 'not-pending' }
  | { ok: false; reason: 'existing'; catalogId: string }

/**
 * UC-12 steps 6–7: add the previewed recipe to the catalog (REQ-12.4). It's
 * searchable at once (REQ-12.5), with no photo (REQ-12.7).
 */
export async function confirmImport(importId: string): Promise<ConfirmResult> {
  const row = await getImport(importId)
  if (!row) return { ok: false, reason: 'missing' }
  if (row.status !== 'pending' || !row.parsed) return { ok: false, reason: 'not-pending' }

  const existing = await findExisting(row.url)
  if (existing) {
    await appDb()`update app.catalog_import set status = 'rejected', error = 'Already in the catalog.' where import_id = ${importId}`
    return { ok: false, reason: 'existing', catalogId: existing.catalogId }
  }

  const { input, sourceSite, sourceUrl } = row.parsed
  const id = randomUUID()
  const sql = catalogWriteDb()
  const lines = input.ingredients.map((i, n) => ({ ...i, position: n + 1, rawText: buildRawText(i) }))
  try {
    await sql.transaction([
      sql`
        insert into catalog.recipe (catalog_id, title, description, cuisine, tags, servings, prep_minutes, cook_minutes,
                                    source_url, source_site, extra)
        values (${id}, ${input.title}, ${input.description}, ${input.cuisine}, ${input.tags}::text[], ${input.servings},
                ${input.prepMinutes}, ${input.cookMinutes}, ${sourceUrl}, ${sourceSite},
                ${JSON.stringify({ import_id: importId })}::jsonb)`,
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
        ) as x(position, quantity, quantity_max, unit, name, note, raw_text)`,
      sql`
        insert into catalog.recipe_step (catalog_id, position, text)
        select ${id}, x.position, x.text
        from unnest(${input.steps.map((_, n) => n + 1)}::int[], ${input.steps}::text[]) as x(position, text)`,
    ])
  } catch (err) {
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505') {
      const now = await findExisting(sourceUrl) // added by someone else meanwhile
      if (now) return { ok: false, reason: 'existing', catalogId: now.catalogId }
    }
    throw err
  }
  await appDb()`update app.catalog_import set status = 'imported', catalog_id = ${id}, error = null where import_id = ${importId}`
  return { ok: true, catalogId: id }
}

/** UC-12 A4: the admin rejects the preview; nothing is added. */
export async function discardImport(importId: string): Promise<boolean> {
  if (!isUuid(importId)) return false
  const rows = await appDb()`
    update app.catalog_import set status = 'rejected', error = 'Discarded at the preview.', parsed = null
    where import_id = ${importId} and status = 'pending'
    returning 1`
  return rows.length > 0
}
