'use client'
// The optional dish photo in the recipe form (REQ-2.8, REQ-3.7, REQ-4.12;
// decision 28). The chosen file is checked by its content (NFR-16) and shrunk
// here; only the smaller copy is sent with the form, in a hidden file field.
// The server makes the final WebP versions and stores them.

import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { shrinkPhoto } from '@/lib/photos/browser'
import { checkPhotoFile, PHOTO_ACCEPT, PHOTO_FIELD, type PhotoAction, type RecipePhoto } from '@/lib/photos/rules'

type Props = {
  current: RecipePhoto | null // the photo the recipe has now, if any
  note?: string // e.g. that a saved copy shows the catalog's photo
  error?: string // from the server
  onChange: (changed: boolean) => void
  onBusy: (busy: boolean) => void
}

export function PhotoField({ current, note, error, onChange, onBusy }: Props) {
  const id = useId()
  const [action, setAction] = useState<PhotoAction>('keep')
  const [preview, setPreview] = useState<string | null>(null) // object URL of the new photo
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const sendRef = useRef<HTMLInputElement>(null) // the hidden field that's sent; only used in handlers
  const pickRef = useRef<HTMLInputElement>(null) // the visible file picker; only used in handlers

  // Release the preview's memory when it's replaced or the form goes away.
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview)
  }, [preview])

  function setSent(file: File | null) {
    const input = sendRef.current
    if (!input) return
    const list = new DataTransfer()
    if (file) list.items.add(file)
    input.files = list.files
  }

  function choose(next: PhotoAction, file: File | null, url: string | null) {
    setSent(file)
    setAction(next)
    setPreview(url)
    onChange(next !== 'keep')
  }

  /** Keep or remove: the button disappears afterwards, so keyboard focus goes to the file picker. */
  function undo(next: 'keep' | 'remove') {
    choose(next, null, null)
    setProblem(null)
    pickRef.current?.focus()
  }

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // the original never goes with the form; choosing it again still works
    if (!file) return
    setProblem(null)
    const checked = checkPhotoFile(file.size, new Uint8Array(await file.slice(0, 12).arrayBuffer()))
    if ('error' in checked) {
      setProblem(checked.error)
      return
    }
    setBusy(true)
    onBusy(true)
    try {
      const small = await shrinkPhoto(file)
      const ext = small.type === 'image/webp' ? 'webp' : 'jpg'
      choose('replace', new File([small], `photo.${ext}`, { type: small.type }), URL.createObjectURL(small))
    } catch (err) {
      console.error('Shrinking the photo failed:', err)
      setProblem('This photo couldn’t be read. The file may be damaged. Choose a different JPG or PNG photo up to 10 MB.')
    } finally {
      setBusy(false)
      onBusy(false)
    }
  }

  const shown = action === 'replace' ? preview : action === 'remove' ? null : (current?.url ?? null)
  const message = problem ?? error ?? null

  return (
    <fieldset className="photo-field">
      <legend>Dish photo (optional)</legend>
      <input type="hidden" name={PHOTO_FIELD.action} value={action} />
      <input ref={sendRef} type="file" name={PHOTO_FIELD.file} hidden tabIndex={-1} aria-hidden="true" />

      {shown ? (
        // eslint-disable-next-line @next/next/no-img-element -- a stored WebP or a local preview; nothing to optimize
        <img className="photo-preview" src={shown} alt={action === 'replace' ? 'Your new photo' : 'The recipe’s photo'} />
      ) : (
        <p className="hint">{action === 'remove' ? 'The photo will be removed when you save.' : 'No photo yet.'}</p>
      )}
      {note && action === 'keep' && current && <p className="hint">{note}</p>}

      <label htmlFor={`${id}-photo`}>{shown ? 'Choose a different photo' : 'Choose a photo'}</label>
      <input
        ref={pickRef}
        id={`${id}-photo`}
        type="file"
        accept={PHOTO_ACCEPT}
        onChange={onPick}
        disabled={busy}
        aria-describedby={`${id}-hint${message ? ` ${id}-error` : ''}`}
        aria-invalid={message ? true : undefined}
      />
      <p id={`${id}-hint`} className="hint">
        JPG or PNG up to 10 MB. It’s made smaller in your browser before it’s sent.
      </p>
      {busy && (
        <p className="hint" role="status">
          Making the photo smaller…
        </p>
      )}
      {message && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {message}
        </p>
      )}

      <div className="photo-buttons">
        {action !== 'keep' && (
          <button type="button" className="link-button" onClick={() => undo('keep')}>
            {current ? 'Keep the current photo' : 'Don’t add a photo'}
          </button>
        )}
        {current && action !== 'remove' && (
          <button type="button" className="link-button" onClick={() => undo('remove')}>
            Remove the photo
          </button>
        )}
      </div>
    </fieldset>
  )
}
