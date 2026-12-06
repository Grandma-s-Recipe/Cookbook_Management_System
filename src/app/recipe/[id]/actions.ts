'use server'
// Server actions for the recipe pages: Save a Copy (REQ-2.1, 2.4, 2.5, 2.7),
// saving the edit form (REQ-2.2, REQ-3.3), and keeping a scaled version (REQ-1.14).

import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/session'
import { getCatalogRecipe } from '@/lib/catalog'
import { isLibraryFull } from '@/lib/db'
import { getOwnRecipe, getSaveCopyStatus, libraryFullMessage, saveCopy, updateOwnRecipe, updateOwnRecipeAndPhoto } from '@/lib/library'
import { deletePhotos } from '@/lib/photos/store'
import { userPhotoFolder } from '@/lib/photos/rules'
import { readPhotoForm } from '@/lib/photos/upload'
import { inputFromRecipe, parseRecipeForm, type RecipeFormState } from '@/lib/recipes/form'
import { isUnitSystem, parseScale, scaledVersion } from '@/lib/units'

export type SaveCopyState = {
  error?: string
  full?: boolean
  existing?: { recipeId: string; title: string; createdAt: string }[] // REQ-2.5
}

const FULL_HINT = 'Delete some recipes in your Library to make room, then try again.'

export async function saveCopyAction(_prev: SaveCopyState, form: FormData): Promise<SaveCopyState> {
  const catalogId = String(form.get('catalogId') ?? '')
  const another = form.get('another') === '1' // the user chose "Save another copy"

  const user = await getCurrentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(`/recipe/${catalogId}`)}`)

  let newId: string
  try {
    // Read the catalog recipe again now, not from the page: it may have just been removed.
    const original = await getCatalogRecipe(catalogId)
    if (!original) {
      // REQ-2.4
      return { error: 'Recipe not found/unavailable. It may have just been removed from the catalog, so nothing was saved.' }
    }
    const status = await getSaveCopyStatus(user.userId, catalogId)
    if (status.full) return { full: true, error: `${libraryFullMessage(status.cap)} ${FULL_HINT}` } // REQ-2.7
    if (!another && status.copies.length) return { existing: status.copies } // REQ-2.5
    newId = await saveCopy(user.userId, original)
  } catch (err) {
    if (isLibraryFull(err)) return { full: true, error: `${(err as Error).message}. ${FULL_HINT}` } // two clicks at once
    console.error('Save a Copy failed:', err)
    return { error: 'Your copy wasn’t saved. The recipe database didn’t respond. Please try again in a moment.' }
  }
  redirect(`/recipe/${newId}?saved=1`) // outside the try: redirect() works by throwing
}

export async function updateRecipeAction(_prev: RecipeFormState, form: FormData): Promise<RecipeFormState> {
  const recipeId = String(form.get('recipeId') ?? '')

  const user = await getCurrentUser()
  if (!user) {
    // Don't redirect: that would lose the changes still in the form.
    return {
      message:
        'Your changes weren’t saved because you were logged out after 30 minutes without activity. ' +
        'Log in again in a new tab, then come back here and click Save changes.',
    }
  }

  const { input, errors } = parseRecipeForm(form)
  if (Object.keys(errors).length) {
    return { message: 'Your changes weren’t saved yet. Fix the highlighted fields, then save again.', errors }
  }

  // REQ-3.7, REQ-3.8: a new photo is stored first; whichever photo ends up unused is deleted.
  const photo = await readPhotoForm(form, userPhotoFolder(user.userId))
  if ('error' in photo) return { message: photo.error, errors: { photo: photo.error } }
  const newFiles = photo.uploaded ? [photo.uploaded.url, photo.uploaded.thumbUrl] : []

  try {
    const result = await updateOwnRecipeAndPhoto(user.userId, recipeId, input, photo.change)
    if (!result.saved) {
      await deletePhotos(newFiles)
      return { message: 'This recipe couldn’t be found. It may have been deleted, so your changes weren’t saved.' }
    }
    await deletePhotos(result.unusedPhotoUrls)
  } catch (err) {
    await deletePhotos(newFiles)
    console.error('Saving a recipe failed:', err)
    return { message: 'Your changes weren’t saved. The recipe database didn’t respond. Please try again in a moment.' }
  }
  redirect(`/recipe/${recipeId}?updated=1`)
}

export type KeepScaledState = { error?: string; full?: boolean }

/**
 * REQ-1.14: keep the scaled version shown on the recipe page. For a catalog recipe
 * it's saved as a new copy (counts toward the limit, BR-10); for the user's own
 * recipe it replaces the amounts after the page asked them to confirm.
 * The amounts are worked out again here from the stored recipe, never taken from
 * the browser: only the servings choice and the unit system are sent.
 */
export async function keepScaledAction(_prev: KeepScaledState, form: FormData): Promise<KeepScaledState> {
  const recipeId = String(form.get('recipeId') ?? '')
  const scaleText = String(form.get('scale') ?? '')
  const units = form.get('units')

  const user = await getCurrentUser()
  if (!user) {
    return {
      error:
        'This version wasn’t saved because you were logged out after 30 minutes without activity. ' +
        'Log in again in a new tab, then come back here and try again.',
    }
  }
  if (!isUnitSystem(units)) return { error: 'This version wasn’t saved: the units choice wasn’t recognized. Reload the page and try again.' }

  let target: string
  try {
    const original = await getCatalogRecipe(recipeId)
    if (original) {
      const scale = parseScale(scaleText, original.servings)
      if (!scale) return { error: 'This version wasn’t saved: the servings amount isn’t valid. Fix it, then try again.' }
      const status = await getSaveCopyStatus(user.userId, original.id)
      if (status.full) return { full: true, error: `${libraryFullMessage(status.cap)} ${FULL_HINT}` } // BR-10
      target = `/recipe/${await saveCopy(user.userId, original, scaledVersion(original, scale, units))}?saved=1`
    } else {
      const own = await getOwnRecipe(user.userId, recipeId)
      if (!own) return { error: 'Recipe not found/unavailable. It may have just been deleted, so nothing was saved.' }
      const scale = parseScale(scaleText, own.servings)
      if (!scale) return { error: 'This version wasn’t saved: the servings amount isn’t valid. Fix it, then try again.' }
      const saved = await updateOwnRecipe(user.userId, own.id, inputFromRecipe(scaledVersion(own, scale, units)))
      if (!saved) return { error: 'Recipe not found/unavailable. It may have just been deleted, so nothing was saved.' }
      target = `/recipe/${own.id}?scaled=1`
    }
  } catch (err) {
    if (isLibraryFull(err)) return { full: true, error: `${(err as Error).message}. ${FULL_HINT}` }
    console.error('Keeping a scaled version failed:', err)
    return { error: 'This version wasn’t saved. The recipe database didn’t respond. Please try again in a moment.' }
  }
  redirect(target) // outside the try: redirect() works by throwing
}
