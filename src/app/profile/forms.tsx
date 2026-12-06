'use client'
// The Profile forms (UC-7). Each sends its fields to a server action in actions.ts
// and shows what comes back (NFR-19). Changes need the current password (UC-7 A1).

import Link from 'next/link'
import { useActionState, useRef } from 'react'
import { describedBy, useFocusFirstError } from '@/components/useFocusFirstError'
import {
  changeEmailAction,
  changePasswordAction,
  changeUsernameAction,
  confirmEmailChangeAction,
  deleteAccountAction,
  type ProfileFormState,
} from './actions'

const initial: ProfileFormState = {}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} className="field-error">
      {message}
    </p>
  )
}

function FormError({ state }: { state: ProfileFormState }) {
  if (!state.errors?.form) return null
  return (
    <p className="notice notice-error" role="alert">
      {state.errors.form}
    </p>
  )
}

/** The current-password box every change needs. `id` must be unique on the page. */
function CurrentPassword({ id, error }: { id: string; error?: string }) {
  return (
    <>
      <label htmlFor={id}>Current password</label>
      <input
        id={id}
        name="current"
        type="password"
        autoComplete="current-password"
        required
        aria-invalid={!!error}
        aria-describedby={describedBy(error && `${id}-error`)}
      />
      <FieldError id={`${id}-error`} message={error} />
    </>
  )
}

export function UsernameForm({ username }: { username: string }) {
  const [state, action, pending] = useActionState(changeUsernameAction, initial)
  const e = state.errors ?? {}
  const formRef = useRef<HTMLFormElement>(null)
  useFocusFirstError(formRef, state)
  return (
    <form ref={formRef} action={action} className="form form-small" noValidate aria-labelledby="username-heading">
      <h2 id="username-heading">Username</h2>
      <FormError state={state} />
      <label htmlFor="new-username">New username</label>
      <input
        id="new-username"
        name="username"
        autoComplete="username"
        required
        defaultValue={state.values?.username ?? username}
        aria-invalid={!!e.username}
        aria-describedby={describedBy('new-username-hint', e.username && 'new-username-error')}
      />
      <p id="new-username-hint" className="hint">3–30 letters, numbers, dots, dashes, or underscores.</p>
      <FieldError id="new-username-error" message={e.username} />
      <CurrentPassword id="username-current" error={e.current} />
      <button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Change username'}</button>
    </form>
  )
}

export function EmailForm() {
  const [state, action, pending] = useActionState(changeEmailAction, initial)
  const e = state.errors ?? {}
  const formRef = useRef<HTMLFormElement>(null)
  useFocusFirstError(formRef, state)
  return (
    <form ref={formRef} action={action} className="form form-small" noValidate aria-labelledby="email-heading">
      <h2 id="email-heading">Email</h2>
      <FormError state={state} />
      <label htmlFor="new-email">New email address</label>
      <input
        id="new-email"
        name="email"
        type="email"
        autoComplete="email"
        required
        defaultValue={state.values?.email}
        aria-invalid={!!e.email}
        aria-describedby={describedBy('new-email-hint', e.email && 'new-email-error')}
      />
      <p id="new-email-hint" className="hint">
        We’ll email a link to the new address. Your current email stays until you use it (within 24 hours).
      </p>
      <FieldError id="new-email-error" message={e.email} />
      <CurrentPassword id="email-current" error={e.current} />
      <button type="submit" disabled={pending}>{pending ? 'Sending…' : 'Send confirmation link'}</button>
    </form>
  )
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePasswordAction, initial)
  const e = state.errors ?? {}
  const formRef = useRef<HTMLFormElement>(null)
  useFocusFirstError(formRef, state)
  return (
    <form ref={formRef} action={action} className="form form-small" noValidate aria-labelledby="password-heading">
      <h2 id="password-heading">Password</h2>
      <FormError state={state} />
      <CurrentPassword id="password-current" error={e.current} />
      <label htmlFor="new-password">New password</label>
      <input
        id="new-password"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        aria-invalid={!!e.password}
        aria-describedby={describedBy('new-password-hint', e.password && 'new-password-error')}
      />
      <p id="new-password-hint" className="hint">At least 8 characters. Other browsers logged in to your account will be logged out.</p>
      <FieldError id="new-password-error" message={e.password} />
      <label htmlFor="new-confirm">Confirm new password</label>
      <input
        id="new-confirm"
        name="confirm"
        type="password"
        autoComplete="new-password"
        required
        aria-invalid={!!e.confirm}
        aria-describedby={describedBy(e.confirm && 'new-confirm-error')}
      />
      <FieldError id="new-confirm-error" message={e.confirm} />
      <button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Change password'}</button>
    </form>
  )
}

export function DeleteAccountForm() {
  const [state, action, pending] = useActionState(deleteAccountAction, initial)
  const e = state.errors ?? {}
  const formRef = useRef<HTMLFormElement>(null)
  useFocusFirstError(formRef, state)
  return (
    <form ref={formRef} action={action} className="form form-small" noValidate>
      <FormError state={state} />
      <label className="checkbox">
        <input name="understand" type="checkbox" required />
        I understand my account and all my recipes will be deleted permanently.
      </label>
      <CurrentPassword id="delete-current" error={e.current} />
      <div className="actions">
        <button type="submit" className="danger" disabled={pending}>
          {pending ? 'Deleting…' : 'Delete my account'}
        </button>
        <Link href="/profile">Cancel</Link>
      </div>
    </form>
  )
}

export function ConfirmEmailForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(confirmEmailChangeAction, initial)
  if (state.message) {
    return (
      <>
        <p className="notice notice-ok" role="status">
          {state.message}
        </p>
        <p>
          <Link href="/profile">Go to your profile</Link>
        </p>
      </>
    )
  }
  return (
    <form action={action} className="form form-small">
      <FormError state={state} />
      <input type="hidden" name="token" value={token} />
      <button type="submit" disabled={pending}>{pending ? 'Confirming…' : 'Confirm my new email'}</button>
    </form>
  )
}
