// Confirm removing a catalog recipe: /admin/catalog/<id>/remove (REQ-11.3 · UC-11 A1 · BR-6; decision 31).

import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { getCatalogRecipeForCuration } from '@/lib/curation'
import { requireAdminPage } from '../../../guard'
import { removeCatalogAction } from '../../actions'

export const metadata: Metadata = { title: 'Remove catalog recipe' }

type Params = Promise<{ id: string }>

export default function RemoveCatalogPage({ params }: { params: Params }) {
  return (
    <section className="narrow">
      <Suspense fallback={<p className="loading" role="status">Loading…</p>}>
        <RemoveContent params={params} />
      </Suspense>
    </section>
  )
}

async function RemoveContent({ params }: { params: Params }) {
  const { id } = await params
  await requireAdminPage(`/admin/catalog/${id}/remove`)
  const recipe = await getCatalogRecipeForCuration(id)
  if (!recipe || recipe.status === 'removed') notFound()

  return (
    <>
      <h1>Remove “{recipe.title}” from the catalog?</h1>
      {recipe.copies > 0 ? (
        // UC-11 A1
        <p className="notice" role="note">
          {recipe.copies} {recipe.copies === 1 ? 'user has' : 'users have'} saved a copy. Those copies stay in their Libraries and
          show “Original no longer available” (BR-6, REQ-2.6).
        </p>
      ) : (
        <p className="hint">Nobody has saved a copy of it.</p>
      )}
      <p>It won’t appear in search or open from the catalog any more. You can restore it later from the curation dashboard.</p>
      <form action={removeCatalogAction} className="actions">
        <input type="hidden" name="recipeId" value={recipe.id} />
        <input type="hidden" name="version" value={recipe.version} />
        <button type="submit" className="danger">
          Remove from catalog
        </button>
        <Link href={`/admin/catalog/${recipe.id}`}>Cancel</Link>
      </form>
    </>
  )
}
