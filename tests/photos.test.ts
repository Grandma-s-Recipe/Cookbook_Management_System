/** @jest-environment node */
// Recipe photos: the file checks, whose photos may be deleted, and the stored
// WebP versions (REQ-2.8, REQ-3.7, REQ-3.8, NFR-16).
import sharp from 'sharp'
import { makePhotoVersions, PhotoError } from '../src/lib/photos/encode'
import {
  checkPhotoFile,
  DISPLAY_MAX_BYTES,
  DISPLAY_MAX_PX,
  isOwnPhotoUrl,
  isPhotoAction,
  MAX_PHOTO_FILE_BYTES,
  MAX_UPLOAD_BYTES,
  ownPhotoUrls,
  photoFromColumns,
  sniffPhotoKind,
  THUMB_MAX_BYTES,
  THUMB_MAX_PX,
} from '../src/lib/photos/rules'

const USER = '0b6f3c2e-5d1a-4e8b-9c7d-2a1f0e9d8c7b'
const OTHER = '7e2d4c1b-9a8f-4b6e-8d5c-3f2e1d0c9b8a'
// Made-up storage host (.test can't be a real site).
const own = (name: string) => `https://store.blob.test/recipes/${USER}/${name}`

const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d])
const WEBP = new TextEncoder().encode('RIFF\u0000\u0000\u0000\u0000WEBP')
const GIF = new TextEncoder().encode('GIF89a......')

// --- Checking the chosen file (REQ-3.7, NFR-16) ------------------------------------

test('the photo type is read from its content (NFR-16)', () => {
  expect(sniffPhotoKind(JPG)).toBe('jpg')
  expect(sniffPhotoKind(PNG)).toBe('png')
  expect(sniffPhotoKind(WEBP)).toBe('webp')
  expect(sniffPhotoKind(GIF)).toBeNull()
  expect(sniffPhotoKind(new Uint8Array(0))).toBeNull()
})

test('only JPG or PNG photos up to 10 MB can be chosen (REQ-3.7)', () => {
  expect(checkPhotoFile(3_000_000, JPG)).toEqual({ kind: 'jpg' })
  expect(checkPhotoFile(MAX_PHOTO_FILE_BYTES, PNG)).toEqual({ kind: 'png' })
  const big = checkPhotoFile(MAX_PHOTO_FILE_BYTES + 1, JPG)
  expect('error' in big && big.error).toMatch(/10 MB/)
  const webp = checkPhotoFile(1000, WEBP) // stored as WebP, but users choose JPG or PNG
  expect('error' in webp && webp.error).toMatch(/JPG or PNG/)
  expect('error' in checkPhotoFile(1000, GIF)).toBe(true)
  expect('error' in checkPhotoFile(0, JPG)).toBe(true)
})

test('the form only accepts keep, replace, or remove', () => {
  expect(['keep', 'replace', 'remove'].every(isPhotoAction)).toBe(true)
  expect(isPhotoAction('delete')).toBe(false)
  expect(isPhotoAction(null)).toBe(false)
})

// --- Whose photo may be deleted (REQ-2.8, REQ-3.8) ----------------------------------------

test('only the user’s own uploads may be deleted, never a catalog photo on a copy', () => {
  expect(isOwnPhotoUrl(own('a.webp'), USER)).toBe(true)
  expect(isOwnPhotoUrl(own('a.webp'), OTHER)).toBe(false)
  expect(isOwnPhotoUrl('https://store.blob.test/catalog/pancakes.webp', USER)).toBe(false)
  expect(isOwnPhotoUrl(`https://store.blob.test/catalog/recipes/${USER}/a.webp`, USER)).toBe(false)
  expect(isOwnPhotoUrl('not a url', USER)).toBe(false)

  expect(ownPhotoUrls({ url: own('a.webp'), thumbUrl: own('a-thumb.webp') }, USER)).toEqual([own('a.webp'), own('a-thumb.webp')])
  expect(ownPhotoUrls({ url: 'https://store.blob.test/catalog/p.webp', thumbUrl: 'https://store.blob.test/catalog/p-thumb.webp' }, USER)).toEqual([])
  expect(ownPhotoUrls(null, USER)).toEqual([])
})

test('a photo needs both of its files', () => {
  expect(photoFromColumns('u', 't')).toEqual({ url: 'u', thumbUrl: 't' })
  expect(photoFromColumns('u', null)).toBeNull()
  expect(photoFromColumns(null, null)).toBeNull()
})

// --- The stored WebP versions (REQ-3.7) ----------------------------------------------------

/** A busy, hard-to-compress test photo, as the browser would send it (under MAX_UPLOAD_BYTES). */
async function noisyJpeg(width: number, height: number): Promise<Buffer> {
  const image = sharp({ create: { width, height, channels: 3, background: { r: 180, g: 120, b: 60 }, noise: { type: 'gaussian', mean: 128, sigma: 40 } } })
  const raw = await image.png().toBuffer()
  for (const quality of [80, 60, 40, 20]) {
    const jpeg = await sharp(raw).jpeg({ quality }).toBuffer()
    if (jpeg.length <= MAX_UPLOAD_BYTES) return jpeg
  }
  throw new Error('test photo too large')
}

async function expectWebpWithin(buffer: Buffer, maxPx: number, maxBytes: number) {
  expect(sniffPhotoKind(buffer)).toBe('webp')
  expect(buffer.length).toBeLessThanOrEqual(maxBytes)
  const meta = await sharp(buffer).metadata()
  expect(meta.format).toBe('webp')
  expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(maxPx)
  return meta
}

test('a busy photo becomes a display version and a thumbnail within their limits', async () => {
  const { display, thumb } = await makePhotoVersions(await noisyJpeg(1200, 900))
  await expectWebpWithin(display, DISPLAY_MAX_PX, DISPLAY_MAX_BYTES)
  await expectWebpWithin(thumb, THUMB_MAX_PX, THUMB_MAX_BYTES)
}, 30_000)

test('a PNG with transparency works too', async () => {
  const png = await sharp({ create: { width: 600, height: 400, channels: 4, background: { r: 0, g: 128, b: 0, alpha: 0.5 } } })
    .png()
    .toBuffer()
  const { display, thumb } = await makePhotoVersions(png)
  expect((await expectWebpWithin(display, DISPLAY_MAX_PX, DISPLAY_MAX_BYTES)).width).toBe(600)
  expect((await expectWebpWithin(thumb, THUMB_MAX_PX, THUMB_MAX_BYTES)).width).toBe(400)
})

test('small photos are not enlarged', async () => {
  const jpeg = await sharp({ create: { width: 120, height: 80, channels: 3, background: '#c33' } }).jpeg().toBuffer()
  const { display, thumb } = await makePhotoVersions(jpeg)
  expect((await sharp(display).metadata()).width).toBe(120)
  expect((await sharp(thumb).metadata()).width).toBe(120)
})

test('a sideways phone photo is turned upright, and its camera details dropped', async () => {
  // Stored 300 × 200, with EXIF saying "rotate 90°": it should come out 200 × 300.
  const jpeg = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#357' } })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer()
  const { display } = await makePhotoVersions(jpeg)
  const meta = await sharp(display).metadata()
  expect([meta.width, meta.height]).toEqual([200, 300])
  expect(meta.exif).toBeUndefined()
})

test('files that aren’t images, or are too large, are refused (NFR-16)', async () => {
  await expect(makePhotoVersions(Buffer.from('this is not a photo'))).rejects.toBeInstanceOf(PhotoError)
  await expect(makePhotoVersions(Buffer.from(GIF))).rejects.toBeInstanceOf(PhotoError)
  await expect(makePhotoVersions(Buffer.alloc(0))).rejects.toBeInstanceOf(PhotoError)
  await expect(makePhotoVersions(Buffer.alloc(MAX_UPLOAD_BYTES + 1, 1))).rejects.toBeInstanceOf(PhotoError)
})
