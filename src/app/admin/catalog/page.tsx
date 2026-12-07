// Curation dashboard: /admin/catalog (SRS §4.11 · UC-11 · REQ-11.1; decision 31).
// Admins only. Lists failed imports and catalog recipes that need a look, and
// finds any catalog recipe to edit, remove, or restore.

import type { Metadata } from 'next'
import Form from 'next/form'
import Link from 'next/link'
import { Suspense } from 'react'
import { findCatalogRecipes, listFailedImports, listFlaggedRecipes } from '@/lib/curation'
import { requireAdminPage } from '../guard'
import { dismissImportAction } from './actions'

export const metadata: Metadata = { title: 'Catalog curation' }

type SearchParams = Promise<Record<string, string | string[] | undefined>>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? (v[0] ?? '') : (v ?? ''))

const DONE: Record<string, string> = {
  removed: 'The recipe was removed from the catalog. Saved copies stay in users’ Libraries; you can restore it by searching for it below.',
  dismissed: 'The failed import was dismissed.',
}
const ERRORS: Record<string, string> = {
  conflict: 'Nothing was changed, because another admin changed that recipe meanwhile. Open it again to see the latest version.',
  missing: 'That recipe or import couldn’t be found. It may have been removed or dealt with meanwhile.',
  db: 'Nothing was changed. The catalog database didn’t respond, or DATABASE_URL_CATALOG_WRITE isn’t set. Please try again in a moment.',
}
const STATUS: Record<string, string> = { active: 'Active', failed: 'Failed', removed: 'Removed' }
const when = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })

export default function CurationPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <section>
      <h1>Catalog curation</h1>
      <p>
        <Link href="/admin">← Admin console</Link> · <Link href="/admin/import">Import a recipe by URL</Link>
      </p>
      <Suspense fallback={<p className="loading" role="status">Loading…</p>}>
        <CurationContent searchParams={searchParams} />
      </Suspense>
    </section>
  )
}

async function CurationContent({ searchParams }: { searchParams: SearchParams }) {
  await requireAdminPage('/admin/catalog')
  const query = await searchParams
  const search = one(query.q).slice(0, 100)

  let data: {
    imports: Awaited<ReturnType<typeof listFailedImports>>
    flagged: Awaited<ReturnType<typeof listFlaggedRecipes>>
    found: Awaited<ReturnType<typeof findCatalogRecipes>> | null
  }
  try {
    const [imports, flagged, found] = await Promise.all([
      listFailedImports(),
      listFlaggedRecipes(),
      search ? findCatalogRecipes(search) : Promise.resolve(null),
    ])
    data = { imports, flagged, found }
  } catch (err) {
    console.error('Loading the curation dashboard failed:', err)
    return (
      <p className="notice notice-error" role="alert">
        The dashboard couldn’t be loaded. The database didn’t respond. If you just updated the code, run db/schema.sql on this
        database. Then reload the page.
      </p>
    )
  }
  const { imports, flagged, found } = data
  const doneText = DONE[one(query.done)]
  const errorText = ERRORS[one(query.error)]

  return (
    <>
      {doneText && (
        <p className="notice notice-ok" role="status">
          {doneText}
        </p>
      )}
      {errorText && (
        <p className="notice notice-error" role="alert">
          {errorText}
        </p>
      )}

      <section aria-labelledby="find-heading" className="admin-panel">
        <h2 id="find-heading">Find a catalog recipe</h2>
        <Form action="/admin/catalog" className="search-row">
          <label htmlFor="catalog-search" className="visually-hidden">
            Recipe title
          </label>
          <input id="catalog-search" name="q" type="search" placeholder="Recipe title" defaultValue={search} />
          <button type="submit">Find</button>
          {search && <Link href="/admin/catalog">Clear</Link>}
        </Form>
        {found && (
          found.length ? (
            <ul className="curation-list">
              {found.map((r) => (
                <li key={r.catalogId}>
                  <Link href={`/admin/catalog/${r.catalogId}`}>{r.title}</Link>{' '}
                  <span className="hint">
                    {r.sourceSite} · {STATUS[r.status]}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">No catalog recipe has “{search}” in its title.</p>
          )
        )}
      </section>

      {/* REQ-11.1 */}
      <section aria-labelledby="imports-heading" className="admin-panel">
        <h2 id="imports-heading">Failed imports ({imports.length})</h2>
        {imports.length ? (
          <ul className="curation-list">
            {imports.map((i) => (
              <li key={i.importId}>
                <p>
                  <strong className="break-anywhere">{i.url}</strong>
                </p>
                <p className="field-error">{i.error ?? 'No reason was recorded.'}</p>
                <p className="hint">
                  {when.format(new Date(i.createdAt))} UTC{i.requestedBy ? `, by ${i.requestedBy}` : ''}
                </p>
                <form action={dismissImportAction}>
                  <input type="hidden" name="importId" value={i.importId} />
                  <button type="submit" className="link-button">
                    Dismiss<span className="visually-hidden"> the import of {i.url}</span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">No failed imports. Imports by URL are listed here when they fail.</p>
        )}
      </section>

      <section aria-labelledby="flagged-heading" className="admin-panel">
        <h2 id="flagged-heading">Recipes that need a look ({flagged.length})</h2>
        {flagged.length ? (
          <ul className="curation-list">
            {flagged.map((r) => (
              <li key={r.catalogId}>
                <p>
                  <Link href={`/admin/catalog/${r.catalogId}`}>{r.title}</Link>{' '}
                  <span className="hint break-anywhere">{r.sourceUrl}</span>
                </p>
                <ul>
                  {r.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">Nothing flagged. Every catalog recipe has ingredients, steps, and credited photos.</p>
        )}
      </section>
    </>
  )
}
