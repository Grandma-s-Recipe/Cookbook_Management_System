/** @jest-environment node */
// NFR-20: at least 90% character accuracy on printed recipes scanned at 300 DPI.
// NFR-2: text within 15 seconds at the 90th percentile for one 300-DPI image.
//
// Uses the same Tesseract.js settings as the scan page (decision 27) on the scans
// of our printed test pages in tests/fixtures/ocr/ (recipe-1.jpg … recipe-5.jpg,
// or .png), compared with the expected text in recipe-N.txt. Skipped when there
// are no scans yet. The first run downloads Tesseract's English data (about
// 10 MB) to a temporary folder, so it needs internet access.
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createWorker, PSM, type Worker } from 'tesseract.js'
import { characterAccuracy } from '../src/lib/ocr/accuracy'

const DIR = path.join(__dirname, 'fixtures', 'ocr')

const pages = [1, 2, 3, 4, 5]
  .map((n) => ({
    n,
    image: ['jpg', 'jpeg', 'png'].map((ext) => path.join(DIR, `recipe-${n}.${ext}`)).find((file) => existsSync(file)),
    expected: path.join(DIR, `recipe-${n}.txt`),
  }))
  .filter((p): p is { n: number; image: string; expected: string } => p.image !== undefined)

if (!pages.length) {
  test.skip('OCR accuracy (NFR-20): add the scans recipe-1.jpg … recipe-5.jpg to tests/fixtures/ocr/', () => {})
} else {
  describe('OCR on our printed test pages (NFR-20, NFR-2)', () => {
    let worker: Worker
    const seconds: number[] = []

    beforeAll(async () => {
      worker = await createWorker('eng', 1, { cachePath: path.join(os.tmpdir(), 'forkful-tesseract') })
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_COLUMN })
    }, 120_000)

    afterAll(async () => {
      await worker?.terminate()
    })

    test.each(pages)('page $n is at least 90% accurate (NFR-20)', async ({ n, image, expected }) => {
      const started = Date.now()
      const { data } = await worker.recognize(image)
      seconds.push((Date.now() - started) / 1000)
      const accuracy = characterAccuracy(data.text, readFileSync(expected, 'utf8'))
      console.info(`OCR test page ${n}: ${(accuracy * 100).toFixed(1)}% accurate in ${seconds[seconds.length - 1].toFixed(1)} s`)
      expect(accuracy).toBeGreaterThanOrEqual(0.9)
    }, 60_000)

    test('90% of pages are read within 15 seconds (NFR-2)', () => {
      const sorted = [...seconds].sort((a, b) => a - b)
      const p90 = sorted[Math.ceil(sorted.length * 0.9) - 1]
      expect(p90).toBeLessThanOrEqual(15)
    })
  })
}
