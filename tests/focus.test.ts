/** @jest-environment node */
// Linking fields to their hint and error messages (WCAG 3.3.1, NFR-24): only ids that are on the page.

import { describedBy } from '../src/components/useFocusFirstError'

describe('describedBy', () => {
  test('joins the ids that are present', () => {
    expect(describedBy('password-hint', 'password-error')).toBe('password-hint password-error')
  })

  test('leaves out messages that aren’t shown', () => {
    const error: string | undefined = undefined
    expect(describedBy('password-hint', error && 'password-error')).toBe('password-hint')
  })

  test('nothing at all when there is no hint or error', () => {
    expect(describedBy(undefined, false, null, '')).toBeUndefined()
  })
})
