// One import: the preview to confirm or discard, or what happened to it
// (UC-12 steps 5–7, A1, A2, A4 · REQ-12.4, REQ-12.7, REQ-12.8; decision 32). Admins only.

import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { getImport } from '@/lib/import/service'
import { buildRawText } from '@/lib/recipes/ingredients'
import { formatMinutes } from '@/lib/recipes/view'
import { requireAdminPage } from '../../guard'
import { discardImportAction } from '../actions'
import { ConfirmImportForm } from '../forms'

export const metadata: Metadata = { title: 'Import preview' }

type Params = Promise<{ id: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

export default function ImportPreviewPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <section>
      <p>
        <Link href="/admin/import">← Import a recipe</Link>
      </p>
      <Suspense fallback={<p className="loading" role="status">Loading…</p>}>
        <PreviewContent params={params} searchParams={searchParams} />
      </Suspense>
    </section>
  )
}

async function PreviewContent({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  await requireAdminPage(`/admin/import/${id}`)
  const row = await getImport(id)
  if (!row) notFound()

  if (row.status === 'imported') {
    return (
      <>
        <h1>Added to the catalog</h1>
        {query.added === '1' && (
          <p className="notice notice-ok" role="status">
            The recipe was added and can be found in search now (REQ-12.5).
          </p>
        )}
        <p className="break-anywhere">From {row.url}</p>
        {row.catalogId && (
          <p>
            <Link href={`/recipe/${row.catalogId}`}>View it in the catalog</Link> ·{' '}
            <Link href={`/admin/catalog/${row.catalogId}`}>Edit it or add a photo</Link>
          </p>
        )}
      </>
    )
  }

  if (row.status !== 'pending' || !row.parsed) {
    return (
      <>
        <h1>{row.status === 'failed' ? 'Import failed' : 'Not imported'}</h1>
        <p className="break-anywhere">{row.url}</p>
        <p className="notice notice-error" role="alert">
          {row.error ?? 'No reason was recorded.'}
        </p>
        <p>
          <Link href="/admin/import">Try another address</Link>
        </p>
      </>
    )
  }

  const { input, ingredientLines, unsplit, sourceSite, hadPhoto } = row.parsed
  const facts = [
    input.cuisine && `Cuisine: ${input.cuisine}`,
    input.servings && `Servings: ${input.servings}`,
    input.prepMinutes && `Prep: ${formatMinutes(input.prepMinutes)}`,
    input.cookMinutes && `Cook: ${formatMinutes(input.cookMinutes)}`,
  ].filter(Boolean)

  return (
    <>
      <h1>Preview: {input.title}</h1>
      <p className="notice" role="status">
        Check it against the page before adding it. You can correct anything later in Catalog curation.
        {unsplit > 0 &&
          ` ${unsplit} ingredient ${unsplit === 1 ? 'line' : 'lines'} couldn’t be split into amount, unit, and name, and will be kept as written (marked below).`}
        {hadPhoto && ' The page’s photo isn’t copied (REQ-12.7); the recipe shows a placeholder until you add one.'}
      </p>

      <article className="import-preview">
        <p className="hint break-anywhere">
          Source: {sourceSite} · <a href={row.url} rel="noopener noreferrer" target="_blank">{row.url}</a>
        </p>
        {input.description && <p>{input.description}</p>}
        {facts.length > 0 && <p className="hint">{facts.join(' · ')}</p>}
        {input.tags.length > 0 && <p className="hint">Tags: {input.tags.join(', ')}</p>}

        <h2>Ingredients</h2>
        <ul className="ingredient-list">
          {input.ingredients.map((i, n) => {
            const asWritten = i.quantity === null && i.unit === null && i.note === null && i.name === ingredientLines[n]
            return (
              <li key={n}>
                {buildRawText(i)}
                {asWritten && <span className="hint"> (kept as written)</span>}
              </li>
            )
          })}
        </ul>

        <h2>Steps</h2>
        <ol className="step-list">
          {input.steps.map((s, n) => (
            <li key={n}>{s}</li>
          ))}
        </ol>
      </article>

      <ConfirmImportForm importId={row.importId} />
      <form action={discardImportAction}>
        <input type="hidden" name="importId" value={row.importId} />
        <button type="submit" className="link-button">
          Discard this preview
        </button>
      </form>
    </>
  )
}
