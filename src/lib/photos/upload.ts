// Reading the photo part of a recipe form on the server (REQ-3.7, REQ-4.12;
// decision 28): check it, make the WebP versions, and store them, before the
// recipe itself is saved. Used by the create and edit actions.

import { makePhotoVersions, PhotoError } from '@/lib/photos/encode'
import { isPhotoAction, MAX_UPLOAD_BYTES, PHOTO_FIELD, sniffPhotoKind, type RecipePhoto } from '@/lib/photos/rules'
import { uploadPhoto } from '@/lib/photos/store'
import type { PhotoChange } from '@/lib/library'

export type PhotoFormResult = { change: PhotoChange; uploaded: RecipePhoto | null } | { error: string }

const SAVED_NOTHING = 'Nothing was saved yet.'

/**
 * The photo change the form asks for. A new photo is checked by its content
 * (NFR-16), turned into the stored WebP versions, and uploaded to `folder`
 * (userPhotoFolder(userId), or CATALOG_PHOTO_FOLDER); `uploaded` is then set, so
 * the caller can delete it again if saving the recipe fails.
 */
export async function readPhotoForm(form: FormData, folder: string): Promise<PhotoFormResult> {
  const action = form.get(PHOTO_FIELD.action)
  if (!isPhotoAction(action) || action === 'keep') return { change: { action: 'keep' }, uploaded: null }
  if (action === 'remove') return { change: { action: 'remove' }, uploaded: null }

  const file = form.get(PHOTO_FIELD.file)
  if (!(file instanceof Blob) || file.size === 0) {
    return { error: `The new photo didn’t arrive. Choose it again, then save. ${SAVED_NOTHING}` }
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { error: `The new photo is too large to send. Choose it again, then save. ${SAVED_NOTHING}` }
  }
  const bytes = Buffer.from(await file.arrayBuffer())
  if (!sniffPhotoKind(bytes.subarray(0, 12))) {
    return { error: `The new photo isn’t a JPG, PNG, or WebP image. Choose a JPG or PNG photo up to 10 MB. ${SAVED_NOTHING}` }
  }

  let versions: { display: Buffer; thumb: Buffer }
  try {
    versions = await makePhotoVersions(bytes)
  } catch (err) {
    if (err instanceof PhotoError) return { error: `${err.message} ${SAVED_NOTHING}` }
    console.error('Making photo versions failed:', err)
    return { error: `The photo couldn’t be processed. Please try again in a moment. ${SAVED_NOTHING}` }
  }

  try {
    const uploaded = await uploadPhoto(folder, versions)
    return { change: { action: 'replace', photo: uploaded }, uploaded }
  } catch (err) {
    console.error('Storing a photo failed:', err)
    return {
      error:
        'The photo couldn’t be stored. Photo storage may be full or unavailable for now. ' +
        `Remove the photo and save without it, or try again later. ${SAVED_NOTHING}`,
    }
  }
}
