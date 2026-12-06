'use server'
// Catalog curation actions (UC-11 · REQ-11.1–11.3 · BR-6, BR-7, BR-12; decision 31).
// Each checks the admin role again (REQ-9.6); catalog changes go through
// catalog_writer in src/lib/curation.ts (BR-7, NFR-18).

import { redirect } from 'next/navigation'
import {
  dismissImport,
  getCatalogRecipeForCuration,
  parseCatalogExtras,
  removeCatalogRecipe,
  restoreCatalogRecipe,
  updateCatalogRecipe,
  type CurationResult,
} from '@/lib/curation'
import { isPhotoAction, CATALOG_PHOTO_FOLDER, PHOTO_FIELD } from '@/lib/photos/rules'
import { deletePhotos } from '@/lib/photos/store'
import { readPhotoForm } from '@/lib/photos/upload'
import { parseRecipeForm, type RecipeFormState } from '@/lib/recipes/form'
import { requireAdminAction } from '../guard'

const text = (form: FormData, name: string) => String(form.get(name) ?? '')

const CONFLICT =
  'Your changes weren’t saved, because another admin saved this recipe after you opened it. ' +
  'Reload the page to see their version, then make your change again; what you typed is kept as a draft.'
const GONE = 'This catalog recipe couldn’t be found, or it was removed meanwhile, so nothing was saved. Go back to the curation dashboard.'
const DATABASE_DOWN = 'Nothing was saved. The catalog database didn’t respond, or DATABASE_URL_CATALOG_WRITE isn’t set. Please try again in a moment.'

/** REQ-11.2: save every field of a catalog recipe. */
export async function updateCatalogAction(_prev: RecipeFormState, form: FormData): Promise<RecipeFormState> {
  await requireAdminAction()
  const id = text(form, 'recipeId')
  const version = text(form, 'version')

  const { input, errors } = parseRecipeForm(form)
  if (Object.keys(errors).length) {
    return { message: 'Nothing was saved yet. Fix the highlighted fields, then save again.', errors }
  }

  let current: Awaited<ReturnType<typeof getCatalogRecipeForCuration>>
  try {
    current = await getCatalogRecipeForCuration(id)
  } catch (err) {
    console.error('Loading a catalog recipe failed:', err)
    return { message: DATABASE_DOWN }
  }
  if (!current || current.status === 'removed') return { message: GONE }

  // BR-12: a photo needs its owner or license recorded.
  const photoAction = form.get(PHOTO_FIELD.action)
  const action = isPhotoAction(photoAction) ? photoAction : 'keep'
  const hasPhoto = action === 'replace' || (action === 'keep' && current.photo !== null)
  const extras = parseCatalogExtras(
    {
      sourceSite: text(form, 'sourceSite'),
      sourceUrl: text(form, 'sourceUrl'),
      status: text(form, 'status'),
      photoCredit: text(form, 'photoCredit'),
      flag: text(form, 'flag'),
    },
    hasPhoto,
  )
  if (!extras.ok) {
    return { message: `Nothing was saved yet. ${Object.values(extras.errors).join(' ')}` }
  }

  const photo = await readPhotoForm(form, CATALOG_PHOTO_FOLDER)
  if ('error' in photo) return { message: photo.error, errors: { photo: photo.error } }
  const newFiles = photo.uploaded ? [photo.uploaded.url, photo.uploaded.thumbUrl] : []

  let result: CurationResult
  try {
    result = await updateCatalogRecipe(id, version, input, extras.extras, photo.change)
  } catch (err) {
    await deletePhotos(newFiles)
    console.error('Saving a catalog recipe failed:', err)
    return { message: DATABASE_DOWN }
  }
  if (!result.ok) {
    await deletePhotos(newFiles)
    if (result.reason === 'conflict') return { message: CONFLICT }
    if (result.reason === 'duplicate-url') {
      return { message: 'Nothing was saved: another catalog recipe already has that source address. Check the address, or edit that recipe instead.' }
    }
    return { message: GONE }
  }
  await deletePhotos(result.unusedPhotoUrls)
  redirect(`/admin/catalog/${id}?saved=1`)
}

/** REQ-11.3, UC-11 A1: remove a recipe from the catalog after the confirmation page. */
export async function removeCatalogAction(form: FormData): Promise<void> {
  await requireAdminAction()
  const id = text(form, 'recipeId')
  let result: Awaited<ReturnType<typeof removeCatalogRecipe>>
  try {
    result = await removeCatalogRecipe(id, text(form, 'version'))
  } catch (err) {
    console.error('Removing a catalog recipe failed:', err)
    redirect('/admin/catalog?error=db')
  }
  if (!result.ok) redirect(`/admin/catalog?error=${result.reason}`)
  redirect('/admin/catalog?done=removed')
}

/** Put a removed recipe back in the catalog. */
export async function restoreCatalogAction(form: FormData): Promise<void> {
  await requireAdminAction()
  const id = text(form, 'recipeId')
  let restored = false
  try {
    restored = await restoreCatalogRecipe(id)
  } catch (err) {
    console.error('Restoring a catalog recipe failed:', err)
    redirect('/admin/catalog?error=db')
  }
  redirect(restored ? `/admin/catalog/${id}?saved=restored` : '/admin/catalog?error=missing')
}

/** Take a failed import off the dashboard (REQ-11.1). */
export async function dismissImportAction(form: FormData): Promise<void> {
  await requireAdminAction()
  try {
    await dismissImport(text(form, 'importId'))
  } catch (err) {
    console.error('Dismissing an import failed:', err)
    redirect('/admin/catalog?error=db')
  }
  redirect('/admin/catalog?done=dismissed')
}
