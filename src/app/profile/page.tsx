// Profile: /profile (SRS §4.7). So far only the unit preference (REQ-7.8); the
// username, email, password, and account deletion come with the Profile issue.

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { getCurrentUser } from '@/lib/auth/session'
import { UNIT_SYSTEM_LABELS, UNIT_SYSTEMS, type UnitSystem } from '@/lib/units'
import { saveUnitPreferenceAction } from './actions'

export const metadata: Metadata = { title: 'Profile' }

type SearchParams = Promise<Record<string, string | string[] | undefined>>

const UNIT_HINTS: Record<UnitSystem, string> = {
  original: 'Show each recipe in the units it was written in.',
  us: 'Cups, tablespoons, ounces, pounds, and °F.',
  metric: 'Millilitres, litres, grams, kilograms, and °C.',
}

export default function ProfilePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <section>
      <h1>Profile</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <ProfileContent searchParams={searchParams} />
      </Suspense>
    </section>
  )
}

async function ProfileContent({ searchParams }: { searchParams: SearchParams }) {
  const [user, query] = await Promise.all([getCurrentUser(), searchParams])
  if (!user) redirect(`/login?next=${encodeURIComponent('/profile')}`)

  return (
    <>
      {query.units === 'saved' && (
        <p className="notice notice-ok" role="status">Your unit preference was saved.</p>
      )}
      {query.units === 'error' && (
        <p className="notice notice-error" role="alert">
          Your unit preference wasn’t saved. The account database didn’t respond. Please try again in a moment.
        </p>
      )}
      {query.units === 'invalid' && (
        <p className="notice notice-error" role="alert">
          Your unit preference wasn’t saved because no choice was recognized. Pick one of the options, then save.
        </p>
      )}

      <form action={saveUnitPreferenceAction} className="unit-preference-form">
        <fieldset className="unit-preference">
          <legend>Units on recipe pages</legend>
          {UNIT_SYSTEMS.map((s) => (
            <label key={s}>
              <input type="radio" name="units" value={s} defaultChecked={user.unitPreference === s} />
              <span>
                <strong>{UNIT_SYSTEM_LABELS[s]}</strong>
                <span className="hint"> {UNIT_HINTS[s]}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="hint">You can still switch units on any recipe; this is where each recipe page starts.</p>
        <button type="submit">Save unit preference</button>
      </form>

      <p className="hint">Changing your username, email, and password is coming in a later milestone.</p>
    </>
  )
}
