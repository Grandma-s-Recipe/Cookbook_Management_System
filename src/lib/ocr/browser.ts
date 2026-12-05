// Running OCR in the browser (REQ-4.2, REQ-4.7, REQ-4.9; decision 27).
// Only call these from client components: Tesseract.js and PDF.js are loaded
// when a scan starts, so they're not in any page's bundle until needed. The scan
// stays in this browser; only the OCR program and its English data are downloaded.

import type { Worker as TesseractWorker } from 'tesseract.js'
import { MAX_PDF_PAGES } from '@/lib/ocr/file'

export const OCR_TIMEOUT_MS = 30_000 // REQ-4.7

export type OcrProgress = {
  stage: 'starting' | 'pdf' | 'reading'
  page: number // 1-based
  pages: number
  progress: number // 0 to 1, for the current stage and page
}

/** Raised when the user cancels, or after OCR_TIMEOUT_MS. */
export class OcrStopped extends Error {
  constructor(readonly reason: 'cancelled' | 'timeout') {
    super(reason === 'timeout' ? 'OCR took longer than 30 seconds' : 'OCR was cancelled')
  }
}

/**
 * Turn the first pages of a PDF (at most 5, REQ-4.9) into PNG images at about
 * 300 DPI, so Tesseract can read them. `totalPages` says how many the PDF has.
 */
export async function pdfToImages(
  file: Blob,
  onProgress?: (p: OcrProgress) => void,
): Promise<{ images: Blob[]; totalPages: number }> {
  const pdfjs = await import('pdfjs-dist')
  // PDF.js runs in its own worker script; load the one matching this version.
  pdfjs.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`
  const loading = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  try {
    const pdf = await loading.promise
    const count = Math.min(pdf.numPages, MAX_PDF_PAGES)
    const images: Blob[] = []
    for (let n = 1; n <= count; n++) {
      onProgress?.({ stage: 'pdf', page: n, pages: count, progress: (n - 1) / count })
      const page = await pdf.getPage(n)
      const size = page.getViewport({ scale: 1 }) // in points, 72 per inch
      const scale = Math.min(300 / 72, 4000 / Math.max(size.width, size.height)) // 300 DPI, at most 4000 px
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('This browser can’t draw PDF pages')
      context.fillStyle = '#fff' // PDFs can be transparent; OCR reads best on white
      context.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, canvasContext: context, viewport } as Parameters<typeof page.render>[0]).promise
      images.push(
        await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Couldn’t turn a PDF page into an image'))), 'image/png'),
        ),
      )
      page.cleanup()
    }
    return { images, totalPages: pdf.numPages }
  } finally {
    await loading.destroy() // frees the document and its PDF.js worker
  }
}

/**
 * Read the text in one or more page images with Tesseract.js (REQ-4.9), in page
 * order. Returns the text and a `cancel` to stop early; the promise rejects with
 * OcrStopped when cancelled. The time limit (REQ-4.7) is the caller's: call cancel().
 */
export function readImages(
  images: Blob[],
  onProgress?: (p: OcrProgress) => void,
): { result: Promise<string>; cancel: (reason?: 'cancelled' | 'timeout') => void } {
  let worker: TesseractWorker | null = null
  let stop: (err: OcrStopped) => void = () => {}
  const stopped = new Promise<never>((_resolve, reject) => {
    stop = reject
  })
  let page = 0
  let cancelled = false

  const work = (async () => {
    const { createWorker, PSM } = await import('tesseract.js')
    onProgress?.({ stage: 'starting', page: 1, pages: images.length, progress: 0 })
    worker = await createWorker('eng', 1, {
      logger: (m: { status: string; progress: number }) => {
        if (m.status === 'recognizing text') onProgress?.({ stage: 'reading', page: page + 1, pages: images.length, progress: m.progress })
        else onProgress?.({ stage: 'starting', page: 1, pages: images.length, progress: m.progress })
      },
    })
    if (cancelled) {
      await worker.terminate() // cancelled while Tesseract was loading
      worker = null
      throw new OcrStopped('cancelled')
    }
    // One column of text in reading order: suits recipe pages best (decision 27).
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_COLUMN })
    const texts: string[] = []
    for (page = 0; page < images.length && !cancelled; page++) {
      const { data } = await worker.recognize(images[page])
      texts.push(data.text)
    }
    return texts.join('\n\n')
  })()

  const result = Promise.race([work, stopped]).finally(() => {
    void worker?.terminate()
    worker = null
  })
  work.catch(() => {}) // after a cancel, the abandoned work may still fail; that's expected

  return {
    result,
    cancel: (reason = 'cancelled') => {
      cancelled = true
      stop(new OcrStopped(reason))
    },
  }
}
