// Recipe page: /recipe/<id> (REQ-1.5 · REQ-1.11–1.15 · NFR-11 · BR-8; decisions 23, 26).
//
// The id is either a catalog recipe (anyone can see it) or one of the logged-in
// user's own recipes (only they can see it; REQ-3.2, NFR-17). Anything else,
// including someone else's private recipe, shows the same "Recipe not found" page.

import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache, Suspense } from 'react'
import { RecipeDetail, type OriginalStatus } from '@/components/RecipeDetail'
import type { KeepOption } from '@/components/ScaledRecipe'
import { getCurrentUser } from '@/lib/auth/session'
import { getCatalogRecipe } from '@/lib/catalog'
import { getOwnRecipe, getSaveCopyStatus, libraryFullMessage, type SaveCopyStatus } from '@/lib/library'
import { originalStatus } from '@/lib/recipes/hash'
import { toRecipeContent, type RecipeView } from '@/lib/recipes/view'
import type { UnitSystem } from '@/lib/units'
import { SaveCopy } from './SaveCopy'

type Params = Promise<{ id: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

// The tab title and the page both need the recipe: cache() makes it one lookup per request.
const findCatalogRecipe = cache(getCatalogRecipe)
const findOwnRecipe = cache(getOwnRecipe)

/**
 * The browser tab shows the recipe's title. A private recipe's title is only looked up for its
 * owner, so anyone else's tab says "Recipe not found", the same as the page (REQ-3.2, NFR-17).
 */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { id } = await params
  try {
    let recipe = await findCatalogRecipe(id)
    if (!recipe) {
      const user = await getCurrentUser()
      recipe = user ? await findOwnRecipe(user.userId, id) : null
    }
    if (!recipe) return { title: 'Recipe not found' }
    return { title: recipe.title, description: recipe.description || `${recipe.title}: a recipe on Forkful.` }
  } catch {
    return { title: 'Recipe' } // the page itself explains what went wrong
  }
}

export default function RecipePage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="loading" role="status">Loading recipe…</p>}>
      <RecipeContent params={params} searchParams={searchParams} />
    </Suspense>
  )
}

async function RecipeContent({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ id }, query] = await Promise.all([params, searchParams]) // reading these makes this fresh on every visit

  let recipe: RecipeView | null
  let userId: string | null
  let unitSystem: UnitSystem = 'original' // REQ-1.15: logged-in users start from their preference (REQ-7.8)
  try {
    const [fromCatalog, user] = await Promise.all([findCatalogRecipe(id), getCurrentUser()])
    userId = user?.userId ?? null
    if (user) unitSystem = user.unitPreference
    recipe = fromCatalog ?? (userId ? await findOwnRecipe(userId, id) : null)
  } catch (err) {
    console.error('Recipe page failed:', err)
    // NFR-24: problem, cause, action, and a retry.
    return (
      <div className="notice notice-error" role="alert">
        <p>This recipe couldn’t be loaded. The recipe database didn’t respond.</p>
        <p>
          <a href={`/recipe/${encodeURIComponent(id)}`}>Try again</a> in a moment, or{' '}
          <Link href="/catalog">go back to search</Link>.
        </p>
      </div>
    )
  }

  if (!recipe) notFound() // outside the try, so it isn't caught as an error

  if (recipe.kind === 'catalog') {
    let status: SaveCopyStatus | null | 'logged-out' = 'logged-out'
    if (userId) status = await getSaveCopyStatus(userId, recipe.id).catch(() => null)
    // REQ-1.14: a scaled version of a catalog recipe is kept as a new copy.
    const keep: KeepOption =
      status === 'logged-out'
        ? { kind: 'log-in', loginHref: `/login?next=${encodeURIComponent(`/recipe/${recipe.id}`)}` }
        : status?.full
          ? { kind: 'library-full', message: libraryFullMessage(status.cap) }
          : { kind: 'new-copy' }
    return (
      <RecipeDetail
        recipe={recipe}
        unitSystem={unitSystem}
        keep={keep}
        actions={<SaveCopy catalogId={recipe.id} status={status} />}
      />
    )
  }

  // The user's own recipe: saved copy or private.
  const original = recipe.copyOf ? await checkOriginal(recipe.copyOf) : null
  return (
    <>
      {query.saved === '1' && (
        <p className="notice notice-ok" role="status">
          Saved to your Library. This copy is yours: change anything you like with Edit recipe.
        </p>
      )}
      {query.created === '1' && (
        <p className="notice notice-ok" role="status">Your private recipe was saved to your Library. Only you can see it.</p>
      )}
      {query.updated === '1' && (
        <p className="notice notice-ok" role="status">Your changes were saved.</p>
      )}
      {query.scaled === '1' && (
        <p className="notice notice-ok" role="status">Your recipe now uses the scaled amounts.</p>
      )}
      <RecipeDetail
        recipe={recipe}
        original={original}
        unitSystem={unitSystem}
        keep={{ kind: 'update-own' }}
        actions={
          <>
            <Link href={`/recipe/${recipe.id}/edit`} className="button-link">Edit recipe</Link>
            <Link href={`/library/delete?id=${recipe.id}`}>Delete</Link>
            <Link href="/library">Back to my Library</Link>
          </>
        }
      />
    </>
  )
}

/**
 * REQ-2.6: has the catalog original changed or gone since it was copied?
 * forkful_app can't read the catalog, so read it with catalogDb() and compare here.
 * Null if the catalog can't be reached right now; the page still shows the copy.
 */
async function checkOriginal(copyOf: { catalogId: string; sourceHash: string }): Promise<OriginalStatus | null> {
  try {
    const now = await findCatalogRecipe(copyOf.catalogId)
    const status = originalStatus(copyOf, now && { ...toRecipeContent(now), status: 'active' })
    return { status, catalogId: copyOf.catalogId }
  } catch (err) {
    console.error('Checking the original recipe failed:', err)
    return null
  }
}
