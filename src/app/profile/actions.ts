'use server'
// Profile actions. So far: the unit preference (REQ-7.8). The rest of §4.7 comes
// with the Profile and account deletion issue.

import { redirect } from 'next/navigation'
import { setUnitPreference } from '@/lib/accounts'
import { getCurrentUser } from '@/lib/auth/session'
import { isUnitSystem } from '@/lib/units'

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
