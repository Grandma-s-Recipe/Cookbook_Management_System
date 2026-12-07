// Edit a catalog recipe: /admin/catalog/<id> (UC-11 steps 3–5 · REQ-11.2 · BR-12; decision 31).
// Admins only. The same form as user recipes, without "My notes", plus the
// catalog's own fields: source, status, photo credit, and a flag note.

import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { RecipeForm } from '@/components/RecipeForm'
import { getCatalogRecipeForCuration } from '@/lib/curation'
import { draftFromRecipe } from '@/lib/recipes/form'
import { requireAdminPage } from '../../guard'
import { restoreCatalogAction, updateCatalogAction } from '../actions'

export const metadata: Metadata = { title: 'Edit catalog recipe' }

type Params = Promise<{ id: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

export default function EditCatalogPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <section>
      <p>
        <Link href="/admin/catalog">← Catalog curation</Link>
      </p>
      <Suspense fallback={<p className="loading" role="status">Loading…</p>}>
        <EditContent params={params} searchParams={searchParams} />
      </Suspense>
    </section>
  )
}

async function EditContent({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  const admin = await requireAdminPage(`/admin/catalog/${id}`)

  let recipe: Awaited<ReturnType<typeof getCatalogRecipeForCuration>>
  try {
    recipe = await getCatalogRecipeForCuration(id)
  } catch (err) {
    console.error('Loading a catalog recipe failed:', err)
    return (
      <p className="notice notice-error" role="alert">
        This recipe couldn’t be loaded. The database didn’t respond. Please reload the page in a moment.
      </p>
    )
  }
  if (!recipe) notFound()

  if (recipe.status === 'removed') {
    return (
      <>
        <h1>{recipe.title}</h1>
        <p className="notice" role="status">
          This recipe was removed from the catalog, so nobody can find it. {recipe.copies} saved{' '}
          {recipe.copies === 1 ? 'copy still shows' : 'copies still show'} it in users’ Libraries.
        </p>
        <form action={restoreCatalogAction}>
          <input type="hidden" name="recipeId" value={recipe.id} />
          <button type="submit">Restore to the catalog</button>
        </form>
      </>
    )
  }

  const saved = query.saved === '1' ? 'Saved. The catalog shows the change straight away.' : query.saved === 'restored' ? 'Restored to the catalog.' : null

  const catalogFields = (
    <fieldset className="catalog-fields">
      <legend>Catalog details</legend>
      <input type="hidden" name="version" value={recipe.version} />

      <label htmlFor="sourceSite">Source site *</label>
      <input id="sourceSite" name="sourceSite" required maxLength={100} defaultValue={recipe.source?.site ?? ''} aria-describedby="sourceSite-hint" />
      <p id="sourceSite-hint" className="hint">Shown on the recipe, with a link to the source (BR-8).</p>

      <label htmlFor="sourceUrl">Source address *</label>
      <input id="sourceUrl" name="sourceUrl" type="url" required maxLength={2000} defaultValue={recipe.source?.url ?? ''} aria-describedby="sourceUrl-hint" />
      <p id="sourceUrl-hint" className="hint">The recipe’s web page, or forkful-team:… for our own recipes. Each address can be in the catalog once.</p>

      <label htmlFor="status">Status</label>
      <select id="status" name="status" defaultValue={recipe.status} aria-describedby="status-hint">
        <option value="active">Active: shown in the catalog</option>
        <option value="failed">Failed: hidden until it’s fixed</option>
      </select>
      <p id="status-hint" className="hint">To take it out of the catalog for good, use Remove below.</p>

      <label htmlFor="photoCredit">Photo owner or license</label>
      <input id="photoCredit" name="photoCredit" maxLength={300} defaultValue={recipe.photoCredit ?? ''} aria-describedby="photoCredit-hint" />
      <p id="photoCredit-hint" className="hint">
        Needed when the recipe has a photo (BR-12), like “Photo by our team” or “Unsplash License, by Jane Doe”.
      </p>

      <label htmlFor="flag">Flag for review</label>
      <input id="flag" name="flag" maxLength={300} defaultValue={recipe.flag ?? ''} aria-describedby="flag-hint" />
      <p id="flag-hint" className="hint">A note that keeps it on the dashboard, e.g. a removal request from the source site. Clear it when done.</p>
    </fieldset>
  )

  return (
    <>
      <h1>Edit “{recipe.title}”</h1>
      {saved && (
        <p className="notice notice-ok" role="status">
          {saved}
        </p>
      )}
      <p className="hint">
        {recipe.copies} saved {recipe.copies === 1 ? 'copy' : 'copies'} in users’ Libraries. Copies aren’t changed; they’ll show
        “Original updated” (REQ-2.6).{' '}
        {recipe.status === 'active' && <Link href={`/recipe/${recipe.id}`}>View it in the catalog</Link>}
      </p>
      <RecipeForm
        action={updateCatalogAction}
        initial={draftFromRecipe(recipe)}
        draftKey={`forkful:draft:catalog:${recipe.id}:${admin.userId}`}
        cancelHref="/admin/catalog"
        submitLabel="Save catalog recipe"
        recipeId={recipe.id}
        photo={recipe.photo}
        showNotes={false}
        extraFields={catalogFields}
      />
      <div className="profile-danger">
        <h2>Remove from the catalog</h2>
        <p>Nobody will find it in the catalog any more. Saved copies stay in users’ Libraries (BR-6).</p>
        <p>
          <Link href={`/admin/catalog/${recipe.id}/remove`}>Remove this recipe…</Link>
        </p>
      </div>
    </>
  )
}
