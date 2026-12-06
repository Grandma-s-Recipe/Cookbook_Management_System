'use client'
// Scan a recipe (UC-4 · REQ-4.1–4.10, 4.13 · NFR-2, NFR-16; decision 27).
// Everything here happens in the browser: the scan is checked, turned into text
// with Tesseract.js, split into the recipe form, and never uploaded (REQ-4.9).
// Saving uses the same form and checks as a typed-in recipe (REQ-4.4, REQ-4.8).

import Link from 'next/link'
import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { RecipeForm } from '@/components/RecipeForm'
import { OCR_TIMEOUT_MS, OcrStopped, pdfToImages, readImages, type OcrProgress } from '@/lib/ocr/browser'
import { checkScanFile, MAX_PDF_PAGES, SCAN_ACCEPT } from '@/lib/ocr/file'
import { draftFromScan } from '@/lib/ocr/parse'
import { emptyDraft, type RecipeDraft, type RecipeFormState } from '@/lib/recipes/form'

type Props = {
  action: (prev: RecipeFormState, form: FormData) => Promise<RecipeFormState>
  draftKey: string
}

type Phase =
  | { name: 'choose'; error?: string }
  | { name: 'reading'; progress: OcrProgress | null }
  | { name: 'failed'; message: string }
  | { name: 'review'; text: string; draft: RecipeDraft; unsplit: number; recipeCount: number; note?: string }
  | { name: 'manual' }

function progressText(p: OcrProgress | null): string {
  if (!p || p.stage === 'starting') return 'Getting the text reader ready…'
  const of = p.pages > 1 ? ` page ${p.page} of ${p.pages}` : ''
  if (p.stage === 'pdf') return `Opening the PDF${of}…`
  return `Reading the text${of}…`
}

export function ScanRecipe({ action, draftKey }: Props) {
  const id = useId()
  const [phase, setPhase] = useState<Phase>({ name: 'choose' })
  const [images, setImages] = useState<string[]>([]) // object URLs of the scan, only in this browser
  const [pages, setPages] = useState<Blob[]>([]) // what OCR reads, kept for Retry
  const [formKey, setFormKey] = useState(0) // a new key starts the form again from a new draft
  const [editedText, setEditedText] = useState('')
  // The running scan, if any: how to stop it, and its 30-second timer. Only used in handlers.
  const jobRef = useRef<{ cancel: ((reason?: 'cancelled' | 'timeout') => void) | null; timer: ReturnType<typeof setTimeout> | null }>({
    cancel: null,
    timer: null,
  })

  // Each stage replaces what's on screen, so focus goes to the new stage's main message
  // (not on the first visit). Screen-reader and keyboard users then start from there.
  const stageEl = useRef<HTMLElement | null>(null)
  const firstStage = useRef(true)
  const stageTarget = (el: HTMLElement | null) => {
    stageEl.current = el
  }
  useEffect(() => {
    if (firstStage.current) {
      firstStage.current = false
      return
    }
    stageEl.current?.focus()
  }, [phase.name])

  // REQ-4.10: let go of the scan's images when they're replaced or the page is left.
  useEffect(() => () => images.forEach((url) => URL.revokeObjectURL(url)), [images])
  // Stop a running scan if the page is left.
  useEffect(() => {
    const job = jobRef.current
    return () => {
      job.cancel?.()
      if (job.timer) clearTimeout(job.timer)
    }
  }, [])

  // Ask before leaving while a scan is being read or checked (its text isn't kept).
  useEffect(() => {
    if (phase.name !== 'reading' && phase.name !== 'review') return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [phase.name])

  async function runOcr(toRead: Blob[], note?: string) {
    setPhase({ name: 'reading', progress: null })
    const started = performance.now()
    const job = readImages(toRead, (progress) => setPhase((p) => (p.name === 'reading' ? { name: 'reading', progress } : p)))
    jobRef.current.cancel = job.cancel
    jobRef.current.timer = setTimeout(() => job.cancel('timeout'), OCR_TIMEOUT_MS) // REQ-4.7
    try {
      const text = await job.result
      const seconds = (performance.now() - started) / 1000
      console.info(`OCR took ${seconds.toFixed(1)} s for ${toRead.length} page(s)`) // NFR-2: checked by hand in the browser
      if (!text.trim()) {
        setPhase({
          name: 'failed',
          message:
            'No text was found in this scan. It may be too faint, blurry, or sideways. ' +
            'Try again with a sharper, upright scan at 300 DPI, or type the recipe in.',
        })
        return
      }
      const { draft, unsplit, recipeCount } = draftFromScan(text)
      setEditedText(text)
      setFormKey((k) => k + 1)
      setPhase({ name: 'review', text, draft, unsplit, recipeCount, note })
    } catch (err) {
      if (err instanceof OcrStopped && err.reason === 'cancelled') {
        setPhase({ name: 'choose' })
        return
      }
      if (!(err instanceof OcrStopped)) console.error('OCR failed:', err)
      setPhase({
        name: 'failed',
        message:
          err instanceof OcrStopped
            ? 'Reading the scan took longer than 30 seconds, so it was stopped. A smaller or sharper scan is quicker. Try again, or type the recipe in.'
            : 'The scan couldn’t be read. The text reader may not have loaded (check your internet connection) or the file may be damaged. Try again, or type the recipe in.',
      })
    } finally {
      if (jobRef.current.timer) clearTimeout(jobRef.current.timer)
      jobRef.current.timer = null
      jobRef.current.cancel = null
    }
  }

  async function onChoose(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // so choosing the same file again still works
    if (!file) return

    // REQ-4.5, NFR-16: check the type by content, and the size, before any OCR.
    const firstBytes = new Uint8Array(await file.slice(0, 8).arrayBuffer())
    const checked = checkScanFile(file.size, firstBytes)
    if ('error' in checked) {
      setPhase({ name: 'choose', error: checked.error })
      return
    }

    let toRead: Blob[] = [file]
    let note: string | undefined
    if (checked.kind === 'pdf') {
      setPhase({ name: 'reading', progress: { stage: 'pdf', page: 1, pages: 1, progress: 0 } })
      try {
        const { images: rendered, totalPages } = await pdfToImages(file, (progress) => setPhase({ name: 'reading', progress }))
        toRead = rendered
        if (totalPages > MAX_PDF_PAGES) note = `This PDF has ${totalPages} pages; only the first ${MAX_PDF_PAGES} were read.`
      } catch (err) {
        console.error('Opening the PDF failed:', err)
        setPhase({
          name: 'choose',
          error:
            'This PDF couldn’t be opened. It may be damaged or password-protected. ' +
            'Save it again without a password, or scan the page as a JPG or PNG.',
        })
        return
      }
    }
    setPages(toRead)
    setImages(toRead.map((b) => URL.createObjectURL(b)))
    await runOcr(toRead, note)
  }

  function startOver() {
    setImages([])
    setPages([])
    setEditedText('')
    setPhase({ name: 'choose' })
  }

  function refill() {
    // REQ-4.3: the text can be corrected here, then split into the form again.
    const { draft, unsplit, recipeCount } = draftFromScan(editedText)
    setFormKey((k) => k + 1)
    setPhase((p) => (p.name === 'review' ? { ...p, draft, unsplit, recipeCount } : p))
  }

  const scanColumn = images.length > 0 && (
    <figure className="scan-images">
      {images.map((url, n) => (
        // eslint-disable-next-line @next/next/no-img-element -- a local object URL, so next/image can't optimize it
        <img key={url} src={url} alt={images.length > 1 ? `Your scan, page ${n + 1}` : 'Your scan'} />
      ))}
      <figcaption className="hint">Your scan stays in this browser and isn’t saved.</figcaption>
    </figure>
  )

  if (phase.name === 'choose') {
    return (
      <div className="scan-choose">
        <label htmlFor={`${id}-file`}>Choose a scan or photo of a printed recipe</label>
        <input
          ref={stageTarget}
          id={`${id}-file`}
          type="file"
          accept={SCAN_ACCEPT}
          onChange={onChoose}
          aria-describedby={`${id}-hint${phase.error ? ` ${id}-error` : ''}`}
          aria-invalid={phase.error ? true : undefined}
        />
        <p id={`${id}-hint`} className="hint">
          JPG, PNG, or PDF up to 10 MB (PDFs: the first {MAX_PDF_PAGES} pages). A flat, upright scan at 300 DPI reads best.
          Handwriting usually needs a lot of correcting.
        </p>
        {phase.error && (
          <p id={`${id}-error`} className="field-error" role="alert">
            {phase.error}
          </p>
        )}
        <p>
          <Link href="/recipe/new">Type a recipe in instead</Link>
        </p>
      </div>
    )
  }

  if (phase.name === 'reading') {
    const p = phase.progress
    return (
      <div className="scan-layout">
        {scanColumn}
        <div className="scan-status" role="status" aria-live="polite" ref={stageTarget} tabIndex={-1}>
          <p>{progressText(p)}</p>
          <progress max={1} value={p?.stage === 'reading' ? p.progress : undefined} aria-label="Progress reading the scan" />
          <p className="hint">This usually takes under 15 seconds.</p>
          <button type="button" className="secondary" onClick={() => jobRef.current.cancel?.('cancelled')}>
            Cancel
          </button>
        </div>
      </div>
    )
  }

  if (phase.name === 'failed') {
    // REQ-4.7: retry, or type it in with the scan still on screen.
    return (
      <div className="scan-layout">
        {scanColumn}
        <div>
          <p className="notice notice-error" role="alert" ref={stageTarget} tabIndex={-1}>
            {phase.message}
          </p>
          <div className="scan-buttons">
            <button type="button" onClick={() => runOcr(pages)}>
              Try again
            </button>
            <button type="button" className="secondary" onClick={() => setPhase({ name: 'manual' })}>
              Type it in
            </button>
            <button type="button" className="link-button" onClick={startOver}>
              Choose another file
            </button>
          </div>
        </div>
      </div>
    )
  }

  const reviewing = phase.name === 'review'
  return (
    <div className="scan-layout">
      {scanColumn}
      <div className="scan-review">
        {reviewing ? (
          <>
            <p className="notice" role="status" ref={stageTarget} tabIndex={-1}>
              Check every field against your scan before saving: scanning can misread fractions and units.
              {phase.unsplit > 0 &&
                ` ${phase.unsplit} ingredient ${phase.unsplit === 1 ? 'line' : 'lines'} couldn’t be split into amount, unit, and name, so ${phase.unsplit === 1 ? 'it’s' : 'they’re'} in the Name box as written.`}
              {phase.recipeCount > 1 &&
                ` This file seems to have ${phase.recipeCount} recipes. Only the first was filled in; scan the others separately.`}
              {phase.note && ` ${phase.note}`}
            </p>
            <details className="scan-text">
              <summary>Scanned text</summary>
              <label htmlFor={`${id}-text`} className="visually-hidden">
                Scanned text
              </label>
              <textarea id={`${id}-text`} rows={14} value={editedText} onChange={(e) => setEditedText(e.target.value)} />
              <button type="button" className="secondary" onClick={refill}>
                Fill the form again from this text
              </button>
              <p className="hint">This replaces what’s in the form below.</p>
            </details>
          </>
        ) : (
          <p className="hint" ref={stageTarget} tabIndex={-1}>
            Type the recipe in, using your scan for reference.
          </p>
        )}
        <RecipeForm
          key={reviewing ? `scan-${formKey}` : 'manual'}
          action={action}
          initial={reviewing ? phase.draft : emptyDraft()}
          draftKey={draftKey}
          cancelHref="/recipe/new"
          submitLabel="Save recipe"
        />
        <p>
          <button type="button" className="link-button" onClick={startOver}>
            Scan a different file
          </button>
        </p>
      </div>
    </div>
  )
}
