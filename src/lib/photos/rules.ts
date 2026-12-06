// Recipe photo rules (REQ-3.7, REQ-3.8, NFR-8, NFR-16; decision 28). Pure, so the
// browser, the server, and the tests all use the same numbers.

/** A recipe's stored photo: the display version and its thumbnail, both WebP in Vercel Blob. */
export type RecipePhoto = { url: string; thumbUrl: string }

export const MAX_PHOTO_FILE_BYTES = 10 * 1024 * 1024 // what the user may choose (REQ-3.7)
export const MAX_UPLOAD_BYTES = 800 * 1024 // what the browser sends after shrinking it
export const DISPLAY_MAX_PX = 1200 // longest side; so at most 1,200 px wide (REQ-3.7)
export const DISPLAY_MAX_BYTES = 100 * 1024
export const THUMB_MAX_PX = 400
export const THUMB_MAX_BYTES = 20 * 1024
export const PHOTO_ACCEPT = 'image/jpeg,image/png,.jpg,.jpeg,.png'

/** Form fields the photo control adds to the recipe form. */
export const PHOTO_FIELD = { file: 'photo', action: 'photoAction' } as const
export type PhotoAction = 'keep' | 'replace' | 'remove'

export function isPhotoAction(value: unknown): value is PhotoAction {
  return value === 'keep' || value === 'replace' || value === 'remove'
}

export type PhotoKind = 'jpg' | 'png' | 'webp'

/** What an image really is, from its first bytes (NFR-16). */
export function sniffPhotoKind(b: Uint8Array): PhotoKind | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'png'
  // "RIFF" <size> "WEBP"
  if (
    b.length >= 12 &&
    [0x52, 0x49, 0x46, 0x46].every((v, i) => b[i] === v) &&
    [0x57, 0x45, 0x42, 0x50].every((v, i) => b[i + 8] === v)
  ) {
    return 'webp'
  }
  return null
}

const ALLOWED = 'Choose a JPG or PNG photo up to 10 MB.'

/**
 * Check the photo the user chose, before it's shrunk (REQ-3.7, NFR-16): JPG or
 * PNG by content, at most 10 MB. Errors say the problem, cause, and action (NFR-24).
 */
export function checkPhotoFile(size: number, firstBytes: Uint8Array): { kind: 'jpg' | 'png' } | { error: string } {
  if (size === 0) return { error: `This photo can’t be used because the file is empty. ${ALLOWED}` }
  if (size > MAX_PHOTO_FILE_BYTES) {
    return {
      error: `This photo can’t be used because it’s ${(size / (1024 * 1024)).toFixed(1)} MB, over the 10 MB limit. ${ALLOWED}`,
    }
  }
  const kind = sniffPhotoKind(firstBytes)
  if (kind !== 'jpg' && kind !== 'png') {
    return { error: `This photo can’t be used because it isn’t a JPG or PNG image (whatever its name says). ${ALLOWED}` }
  }
  return { kind }
}

/** Where the user's photos are kept in Vercel Blob. */
export function userPhotoFolder(userId: string): string {
  return `recipes/${userId}/`
}

/** Where catalog photos are kept (added by an admin, REQ-11.2, BR-12). */
export const CATALOG_PHOTO_FOLDER = 'catalog/'

/**
 * True when a stored photo URL is one of this user's own uploads, so it may be
 * deleted (REQ-3.8, REQ-5.5). A saved copy can point at the catalog's photo
 * (REQ-2.8); that one is never deleted with the copy.
 */
export function isOwnPhotoUrl(url: string, userId: string): boolean {
  try {
    return new URL(url).pathname.replace(/^\/+/, '').startsWith(userPhotoFolder(userId))
  } catch {
    return false
  }
}

/** The URLs of a photo that may be deleted for this user (none for a catalog photo). */
export function ownPhotoUrls(photo: RecipePhoto | null, userId: string): string[] {
  if (!photo) return []
  return [photo.url, photo.thumbUrl].filter((u) => isOwnPhotoUrl(u, userId))
}

/** A photo from two database columns; null unless both are set. */
export function photoFromColumns(url: string | null | undefined, thumbUrl: string | null | undefined): RecipePhoto | null {
  return url && thumbUrl ? { url, thumbUrl } : null
}
