// Import a recipe by URL: /admin/import (SRS §4.12 · UC-12 · REQ-12.1; decision 32). Admins only.

import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { listRecentImports } from '@/lib/import/service'
import { requireAdminPage } from '../guard'
import { ImportForm } from './forms'

export const metadata: Metadata = { title: 'Import a recipe' }

type SearchParams = Promise<Record<string, string | string[] | undefined>>

const STATUS: Record<string, string> = { pending: 'Waiting for review', imported: 'Added', failed: 'Failed', rejected: 'Not imported' }
const when = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })

export default function ImportPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <section>
      <h1>Import a recipe by URL</h1>
      <p>
        <Link href="/admin">← Admin console</Link> · <Link href="/admin/catalog">Catalog curation</Link>
      </p>
      <Suspense fallback={<p className="loading" role="status">Loading…</p>}>
        <ImportContent searchParams={searchParams} />
      </Suspense>
    </section>
  )
}

async function ImportContent({ searchParams }: { searchParams: SearchParams }) {
  await requireAdminPage('/admin/import')
  const query = await searchParams

  let recent: Awaited<ReturnType<typeof listRecentImports>> | null = null
  try {
    recent = await listRecentImports()
  } catch (err) {
    console.error('Listing imports failed:', err) // the form still works
  }

  return (
    <>
      {query.done === 'discarded' && (
        <p className="notice notice-ok" role="status">
          The preview was discarded. Nothing was added to the catalog.
        </p>
      )}
      {query.error === 'db' && (
        <p className="notice notice-error" role="alert">
          Nothing was changed. The database didn’t respond. Please try again in a moment.
        </p>
      )}
      <p className="hint">
        You’ll see a preview first, and the recipe is only added when you confirm. Photos are never copied from the page (REQ-12.7);
        add one you own or that’s freely licensed afterwards, in Catalog curation.
      </p>
      <ImportForm />

      <section aria-labelledby="recent-heading" className="admin-panel">
        <h2 id="recent-heading">Recent imports</h2>
        {recent === null ? (
          <p className="hint">The list couldn’t be loaded right now.</p>
        ) : recent.length ? (
          <ul className="curation-list">
            {recent.map((r) => (
              <li key={r.importId}>
                <p>
                  <Link href={`/admin/import/${r.importId}`} className="break-anywhere">
                    {r.url}
                  </Link>
                </p>
                <p className="hint">
                  {STATUS[r.status]} · {when.format(new Date(r.createdAt))} UTC{r.requestedBy ? ` · ${r.requestedBy}` : ''}
                  {r.error && ` · ${r.error}`}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">No imports yet.</p>
        )}
      </section>
    </>
  )
}
