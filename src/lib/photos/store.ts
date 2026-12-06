// Recipe photos in Vercel Blob (REQ-3.7, REQ-3.8, REQ-5.5, NFR-8; decision 28).
// Server only: uses BLOB_READ_WRITE_TOKEN, which Vercel sets when a Blob store
// is connected to the project (copy it into .env.local for local development).

import { randomUUID } from 'node:crypto'
import { del, list, put } from '@vercel/blob'
import type { RecipePhoto } from '@/lib/photos/rules'

const YEAR_SECONDS = 365 * 24 * 60 * 60

/**
 * Store a photo's two versions in `folder` (userPhotoFolder(userId), or
 * CATALOG_PHOTO_FOLDER), with names nobody can guess. If either upload fails,
 * neither is kept, and the error is thrown.
 */
export async function uploadPhoto(folder: string, versions: { display: Buffer; thumb: Buffer }): Promise<RecipePhoto> {
  const base = `${folder}${randomUUID()}`
  const options = {
    access: 'public' as const,
    contentType: 'image/webp',
    addRandomSuffix: false, // the UUID is already unguessable
    cacheControlMaxAge: YEAR_SECONDS, // files never change: a new photo gets a new name
  }
  const [display, thumb] = await Promise.allSettled([
    put(`${base}.webp`, versions.display, options),
    put(`${base}-thumb.webp`, versions.thumb, options),
  ])
  if (display.status === 'fulfilled' && thumb.status === 'fulfilled') {
    return { url: display.value.url, thumbUrl: thumb.value.url }
  }
  const stored = [display, thumb].flatMap((r) => (r.status === 'fulfilled' ? [r.value.url] : []))
  await deletePhotos(stored)
  throw display.status === 'rejected' ? display.reason : (thumb as PromiseRejectedResult).reason
}

/**
 * Delete stored photo files (REQ-3.8, REQ-5.5). Never throws: the recipe change
 * has already been saved, so a failure is only logged (the file is then left
 * over, which costs a little storage but nothing else).
 */
export async function deletePhotos(urls: string[]): Promise<void> {
  if (!urls.length) return
  try {
    await del(urls)
  } catch (err) {
    console.error('Deleting stored photos failed:', urls, err)
  }
}

/**
 * Add up every stored photo file (REQ-6.4). Each page of up to 1,000 files is
 * one "advanced operation" of the free plan's 2,000 a month, so only call this
 * when the admin asks, and save the result (savePhotoStorage in admin.ts).
 */
export async function measurePhotoStorage(): Promise<{ bytes: number; files: number }> {
  let bytes = 0
  let files = 0
  let cursor: string | undefined
  do {
    const page = await list({ cursor, limit: 1000 })
    for (const blob of page.blobs) bytes += blob.size
    files += page.blobs.length
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  return { bytes, files }
}
