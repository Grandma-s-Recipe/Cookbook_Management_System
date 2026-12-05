'use server'
// Profile actions (SRS §4.7, UC-7; decision 29). They read the form, call
// src/lib/accounts.ts, and handle sessions and redirects. Every change needs the
// current password (UC-7 step 3, A1), except the unit preference.

import { redirect } from 'next/navigation'
import {
  cancelEmailChange,
  changePassword,
  changeUsername,
  confirmEmailChange,
  deleteAccount,
  requestEmailChange,
  setUnitPreference,
  type ProfileErrors,
} from '@/lib/accounts'
import { endOtherSessions, endSession, getCurrentUser } from '@/lib/auth/session'
import { deletePhotos } from '@/lib/photos/store'
import { isUnitSystem } from '@/lib/units'

export type ProfileFormState = {
  errors?: ProfileErrors
  message?: string
  values?: Record<string, string>
}

const text = (form: FormData, name: string) => String(form.get(name) ?? '')

const LOGGED_OUT: ProfileFormState = {
  errors: {
    form: 'Nothing was changed, because you were logged out after 30 minutes without activity. Log in again, then make the change.',
  },
}

const DATABASE_DOWN: ProfileFormState = {
  errors: { form: 'Nothing was changed. The account database didn’t respond. Please try again in a moment.' },
}

/** REQ-7.2: change the username. */
export async function changeUsernameAction(_prev: ProfileFormState, form: FormData): Promise<ProfileFormState> {
  const user = await getCurrentUser()
  if (!user) return LOGGED_OUT
  const values = { username: text(form, 'username') }
  let result: Awaited<ReturnType<typeof changeUsername>>
  try {
    result = await changeUsername(user.userId, values.username, text(form, 'current'))
  } catch (err) {
    console.error('Changing the username failed:', err)
    return { ...DATABASE_DOWN, values }
  }
  if (!result.ok) return { errors: result.errors, values }
  redirect('/profile?saved=username')
}

/** REQ-7.3, REQ-7.4: email a link to the new address; the old one stays until it's used. */
export async function changeEmailAction(_prev: ProfileFormState, form: FormData): Promise<ProfileFormState> {
  const user = await getCurrentUser()
  if (!user) return LOGGED_OUT
  const values = { email: text(form, 'email') }
  let result: Awaited<ReturnType<typeof requestEmailChange>>
  try {
    result = await requestEmailChange(user.userId, values.email, text(form, 'current'))
  } catch (err) {
    console.error('Starting an email change failed:', err)
    return { ...DATABASE_DOWN, values }
  }
  if (!result.ok) return { errors: result.errors, values }
  redirect(result.emailSent ? '/profile?saved=email' : '/profile?saved=email-not-sent')
}

/** Cancel a pending email change. */
export async function cancelEmailChangeAction(): Promise<void> {
  const user = await getCurrentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent('/profile')}`)
  try {
    await cancelEmailChange(user.userId)
  } catch (err) {
    console.error('Cancelling an email change failed:', err)
    redirect('/profile?saved=error')
  }
  redirect('/profile?saved=email-cancelled')
}

/** REQ-7.2, REQ-7.4: change the password; other browsers are logged out. */
export async function changePasswordAction(_prev: ProfileFormState, form: FormData): Promise<ProfileFormState> {
  const user = await getCurrentUser()
  if (!user) return LOGGED_OUT
  let result: Awaited<ReturnType<typeof changePassword>>
  try {
    result = await changePassword(user.userId, text(form, 'current'), text(form, 'password'), text(form, 'confirm'))
    if (result.ok) await endOtherSessions(user.userId)
  } catch (err) {
    console.error('Changing the password failed:', err)
    return DATABASE_DOWN
  }
  if (!result.ok) return { errors: result.errors }
  redirect('/profile?saved=password')
}

/** REQ-7.8: the units recipe pages start in. */
export async function saveUnitPreferenceAction(form: FormData): Promise<void> {
  const user = await getCurrentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent('/profile')}`)

  const units = form.get('units')
  if (!isUnitSystem(units)) redirect('/profile?units=invalid')

  let ok = true
  try {
    await setUnitPreference(user.userId, units)
  } catch (err) {
    console.error('Saving the unit preference failed:', err)
    ok = false
  }
  redirect(ok ? '/profile?units=saved' : '/profile?units=error') // outside the try: redirect() works by throwing
}

/** REQ-7.5, UC-7 A2: delete the account and everything in it, then log out. */
export async function deleteAccountAction(_prev: ProfileFormState, form: FormData): Promise<ProfileFormState> {
  const user = await getCurrentUser()
  if (!user) return LOGGED_OUT
  let result: Awaited<ReturnType<typeof deleteAccount>>
  try {
    result = await deleteAccount(user.userId, text(form, 'current'), form.get('understand') === 'on')
  } catch (err) {
    console.error('Deleting an account failed:', err)
    return { errors: { form: 'Your account wasn’t deleted. The account database didn’t respond. Please try again in a moment.' } }
  }
  if (!result.ok) return { errors: result.errors }
  await deletePhotos(result.photoUrls) // never throws
  await endSession()
  redirect('/account-deleted')
}

/** REQ-7.3: the link from the new address's email, confirmed with a button (like /verify). */
export async function confirmEmailChangeAction(_prev: ProfileFormState, form: FormData): Promise<ProfileFormState> {
  try {
    const result = await confirmEmailChange(text(form, 'token'))
    if (!result.ok) return { errors: { form: result.error } }
    return { message: `Your email is now ${result.email}. Use it to log in from now on.` }
  } catch (err) {
    console.error('Confirming an email change failed:', err)
    return { errors: { form: 'Your email wasn’t changed. The account database didn’t respond. Please try the link again in a moment.' } }
  }
}
