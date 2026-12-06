'use client'
// After a form comes back with errors, move focus to the first field marked invalid
// (WCAG 3.3.1, NFR-24). Its error message is linked with aria-describedby, so a screen
// reader reads the field and the message together, and keyboard users are already there.

import { useEffect, type RefObject } from 'react'

export function useFocusFirstError(formRef: RefObject<HTMLFormElement | null>, state: unknown) {
  useEffect(() => {
    const field = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    field?.focus()
  }, [formRef, state])
}

/** aria-describedby from the ids that are actually on the page (hint, error), or nothing. */
export function describedBy(...ids: (string | false | null | undefined)[]): string | undefined {
  const list = ids.filter(Boolean)
  return list.length ? list.join(' ') : undefined
}
