'use client'
// The admin settings form (NFR-29). The rest of the console is plain forms.

import { useActionState, useRef } from 'react'
import { useFocusFirstError } from '@/components/useFocusFirstError'
import type { UsageSettings } from '@/lib/admin'
import { saveSettingsAction, type SettingsFormState } from './actions'

const initial: SettingsFormState = {}

const FIELDS: { name: keyof UsageSettings; label: string; hint: string }[] = [
  { name: 'recipeCap', label: 'Recipe limit per account', hint: 'BR-10. Accounts already over it keep their recipes but can’t add more.' },
  { name: 'recipeWarningAt', label: 'Warn users at this many recipes', hint: 'REQ-10.6. Shown in the Library.' },
  { name: 'storageWarningPercent', label: 'Storage warning level (%)', hint: 'REQ-6.4. The console warns at this share of a free limit.' },
]

export function SettingsForm({ current }: { current: UsageSettings }) {
  const [state, action, pending] = useActionState(saveSettingsAction, initial)
  const e = state.errors ?? {}
  const formRef = useRef<HTMLFormElement>(null)
  useFocusFirstError(formRef, state)
  return (
    <form ref={formRef} action={action} className="form form-small" noValidate aria-labelledby="settings-heading">
      <h2 id="settings-heading">Usage limits</h2>
      <p className="hint">Changes apply straight away, with no redeploy (NFR-29).</p>
      {e.form && (
        <p className="notice notice-error" role="alert">
          {e.form}
        </p>
      )}
      {FIELDS.map((f) => (
        <div key={f.name} className="field">
          <label htmlFor={`setting-${f.name}`}>{f.label}</label>
          <input
            id={`setting-${f.name}`}
            name={f.name}
            inputMode="numeric"
            required
            defaultValue={state.values?.[f.name] ?? String(current[f.name])}
            aria-invalid={!!e[f.name]}
            aria-describedby={`setting-${f.name}-hint${e[f.name] ? ` setting-${f.name}-error` : ''}`}
          />
          <p id={`setting-${f.name}-hint`} className="hint">
            {f.hint}
          </p>
          {e[f.name] && (
            <p id={`setting-${f.name}-error`} className="field-error">
              {e[f.name]}
            </p>
          )}
        </div>
      ))}
      <button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save limits'}</button>
    </form>
  )
}
