'use client'
// Import by URL forms (UC-12): the address form and the "add to catalog" form.

import Link from 'next/link'
import { useActionState, useRef } from 'react'
import { useFocusFirstError } from '@/components/useFocusFirstError'
import { confirmImportAction, startImportAction, type ConfirmFormState, type ImportFormState } from './actions'

export function ImportForm() {
  const [state, action, pending] = useActionState<ImportFormState, FormData>(startImportAction, {})
  const formRef = useRef<HTMLFormElement>(null)
  useFocusFirstError(formRef, state)
  return (
    <form ref={formRef} action={action} className="form form-small" noValidate>
      <label htmlFor="import-url">Recipe page address</label>
      <input
        id="import-url"
        name="url"
        type="url"
        required
        placeholder="https://…"
        defaultValue={state.url}
        aria-describedby={`import-url-hint${state.error ? ' import-url-error' : ''}`}
        aria-invalid={state.error ? true : undefined}
      />
      <p id="import-url-hint" className="hint">
        The page must have schema.org Recipe markup (most recipe sites do). Its robots.txt is checked first, and it’s read once.
      </p>
      {state.error && (
        <p id="import-url-error" className="field-error">
          {state.error}
        </p>
      )}
      {state.existing && (
        // REQ-12.3, UC-12 A3
        <p className="notice" role="status">
          That page is already in the catalog: <Link href={`/admin/catalog/${state.existing.catalogId}`}>{state.existing.title}</Link>
          {state.existing.status !== 'active' && ` (${state.existing.status})`}. Nothing was imported.
        </p>
      )}
      <button type="submit" disabled={pending}>{pending ? 'Reading the page…' : 'Read the page'}</button>
    </form>
  )
}

export function ConfirmImportForm({ importId }: { importId: string }) {
  const [state, action, pending] = useActionState<ConfirmFormState, FormData>(confirmImportAction, {})
  return (
    <form action={action} className="form form-small">
      <input type="hidden" name="importId" value={importId} />
      <label className="checkbox">
        <input name="termsOk" type="checkbox" required />
        I checked this site’s terms of use, and they allow us to keep the recipe’s text in our catalog with a link back (BR-3).
      </label>
      {state.error && (
        <p className="field-error" role="alert">
          {state.error} {state.existingId && <Link href={`/admin/catalog/${state.existingId}`}>Open the existing recipe</Link>}
        </p>
      )}
      <button type="submit" disabled={pending}>{pending ? 'Adding…' : 'Add to the catalog'}</button>
    </form>
  )
}
