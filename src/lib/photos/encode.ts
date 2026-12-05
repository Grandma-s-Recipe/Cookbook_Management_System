// Making the stored versions of a recipe photo, on the server (REQ-3.7, NFR-16;
// decision 28). The browser has already shrunk the photo (REQ-3.7), but not every
// browser can write WebP (Safari can't), so the final WebP files are made here,
// with sharp. Decoding the image here also proves it really is a photo (NFR-16).

import sharp from 'sharp'
import { DISPLAY_MAX_BYTES, DISPLAY_MAX_PX, MAX_UPLOAD_BYTES, THUMB_MAX_BYTES, THUMB_MAX_PX } from '@/lib/photos/rules'

/** A photo that can't be used; the message is shown to the user. */
export class PhotoError extends Error {}

const QUALITIES = [80, 70, 60, 50, 40]
const FORMATS = new Set(['jpeg', 'png', 'webp'])

/** The smallest-loss WebP of `input` that fits in maxPx × maxPx and maxBytes. */
async function webpWithin(input: Buffer, maxPx: number, maxBytes: number): Promise<Buffer> {
  for (let size = maxPx; size >= 64; size = Math.round(size * 0.8)) {
    for (const quality of QUALITIES) {
      const out = await sharp(input)
        .rotate() // follow the camera's orientation, then drop the metadata
        .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
        .webp({ quality, effort: 4 })
        .toBuffer()
      if (out.length <= maxBytes) return out
    }
  }
  throw new PhotoError('This photo couldn’t be made small enough to store. Try a different photo.')
}

/**
 * The display version (at most 1,200 px and 100 KB) and thumbnail (at most 400 px
 * and 20 KB) of an uploaded photo, both WebP (REQ-3.7). Location and camera
 * details are not kept. Throws PhotoError when the file isn't a usable image.
 */
export async function makePhotoVersions(input: Buffer): Promise<{ display: Buffer; thumb: Buffer }> {
  const notAPhoto = new PhotoError(
    'This photo couldn’t be read. The file may be damaged or not really an image. Choose a JPG or PNG photo up to 10 MB.',
  )
  if (input.length === 0 || input.length > MAX_UPLOAD_BYTES) throw notAPhoto
  try {
    const meta = await sharp(input).metadata()
    if (!meta.format || !FORMATS.has(meta.format) || !meta.width || !meta.height) throw notAPhoto
  } catch {
    throw notAPhoto
  }
  const [display, thumb] = await Promise.all([
    webpWithin(input, DISPLAY_MAX_PX, DISPLAY_MAX_BYTES),
    webpWithin(input, THUMB_MAX_PX, THUMB_MAX_BYTES),
  ])
  return { display, thumb }
}
