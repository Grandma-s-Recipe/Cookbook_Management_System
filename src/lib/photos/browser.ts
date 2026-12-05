// Shrinking a dish photo in the browser before it's sent (REQ-3.7; decision 28).
// Client components only. The server then makes the final WebP versions.

import { DISPLAY_MAX_PX, MAX_UPLOAD_BYTES } from '@/lib/photos/rules'

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The browser couldn’t make the photo smaller'))), type, quality),
  )
}

/**
 * The photo at most 1,200 px on its longest side, as WebP (or JPEG in browsers
 * that can't write WebP, like Safari), under MAX_UPLOAD_BYTES. Follows the
 * camera's orientation; transparent parts become white.
 */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file) // decodes it: a broken file fails here
  try {
    const scale = Math.min(1, DISPLAY_MAX_PX / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This browser can’t resize photos')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.9, 0.8, 0.7, 0.6, 0.5]) {
      let blob = await toBlob(canvas, 'image/webp', quality)
      if (blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', quality) // no WebP writer here
      if (blob.size <= MAX_UPLOAD_BYTES) return blob
    }
    throw new Error('The photo is still too large after shrinking')
  } finally {
    bitmap.close()
  }
}
