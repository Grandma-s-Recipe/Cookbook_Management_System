'use server'
// Admin console actions (UC-6 · REQ-6.2–6.4 · NFR-29; decision 30). Each one checks
// the admin role again (REQ-9.6), then reports back through /admin?done=… or ?error=….

import { redirect } from 'next/navigation'
import {
  adminDeleteAccount,
  parseUsageSettings,
  savePhotoStorage,
  saveUsageSettings,
  setAccountDisabled,
  setAccountRole,
  type AdminResult,
  type SettingsErrors,
  type UsageSettings,
} from '@/lib/admin'
import { isUuid } from '@/lib/db'
import { deletePhotos, measurePhotoStorage } from '@/lib/photos/store'
import { requireAdminAction } from './guard'

const text = (form: FormData, name: string) => String(form.get(name) ?? '')

function done(kind: string, username?: string): never {
  const params = new URLSearchParams({ done: kind })
  if (username) params.set('name', username)
  redirect(`/admin?${params}`)
}

/** Error codes, shown as fixed messages on the console (never text from the URL). */
function failed(code: 'own' | 'missing' | 'db' | 'photos'): never {
  redirect(`/admin?error=${code}`)
}

function report(result: AdminResult, kind: string): never {
  if (result.ok) done(kind, result.username)
  failed(result.code)
}

/** REQ-6.2: disable (after the confirmation page) or re-enable an account. */
export async function setDisabledAction(form: FormData): Promise<void> {
  const admin = await requireAdminAction()
  const userId = text(form, 'userId')
  const disable = text(form, 'disabled') === '1'
  if (!isUuid(userId)) failed('missing')
  let result: AdminResult
  try {
    result = await setAccountDisabled(admin.userId, userId, disable)
  } catch (err) {
    console.error('Changing account status failed:', err)
    failed('db')
  }
  report(result, disable ? 'disabled' : 'enabled')
}

/** UC-6: make an account an admin or a home cook. */
export async function setRoleAction(form: FormData): Promise<void> {
  const admin = await requireAdminAction()
  const userId = text(form, 'userId')
  const role = text(form, 'role') === 'admin' ? 'admin' : 'home_cook'
  if (!isUuid(userId)) failed('missing')
  let result: AdminResult
  try {
    result = await setAccountRole(admin.userId, userId, role)
  } catch (err) {
    console.error('Changing a role failed:', err)
    failed('db')
  }
  report(result, role === 'admin' ? 'promoted' : 'demoted')
}

/** REQ-6.3: delete an account (after the confirmation page), with its own photos. */
export async function deleteAccountAdminAction(form: FormData): Promise<void> {
  const admin = await requireAdminAction()
  const userId = text(form, 'userId')
  if (!isUuid(userId)) failed('missing')
  let result: Awaited<ReturnType<typeof adminDeleteAccount>>
  try {
    result = await adminDeleteAccount(admin.userId, userId)
  } catch (err) {
    console.error('Deleting an account failed:', err)
    failed('db')
  }
  // Outside the try: redirect() works by throwing.
  if (!result.ok) failed(result.code)
  await deletePhotos(result.photoUrls) // never throws
  done('deleted', result.username)
}

export type SettingsFormState = { errors?: SettingsErrors & { form?: string }; values?: Record<keyof UsageSettings, string> }

/** NFR-29: change the recipe limit and warning levels, with no redeploy. */
export async function saveSettingsAction(_prev: SettingsFormState, form: FormData): Promise<SettingsFormState> {
  await requireAdminAction()
  const values = {
    recipeCap: text(form, 'recipeCap'),
    recipeWarningAt: text(form, 'recipeWarningAt'),
    storageWarningPercent: text(form, 'storageWarningPercent'),
  }
  const parsed = parseUsageSettings(values)
  if (!parsed.ok) return { errors: parsed.errors, values }
  try {
    await saveUsageSettings(parsed.settings)
  } catch (err) {
    console.error('Saving settings failed:', err)
    return { errors: { form: 'The settings weren’t saved. The database didn’t respond. Please try again in a moment.' }, values }
  }
  done('settings')
}

/** REQ-6.4: measure photo storage now (uses Blob operations, so only on request). */
export async function checkPhotoStorageAction(): Promise<void> {
  await requireAdminAction()
  try {
    const { bytes, files } = await measurePhotoStorage()
    await savePhotoStorage(bytes, files)
  } catch (err) {
    console.error('Measuring photo storage failed:', err)
    failed('photos')
  }
  done('photos')
}
