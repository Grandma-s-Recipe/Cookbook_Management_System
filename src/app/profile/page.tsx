// Profile: /profile (SRS §4.7 · UC-7 · REQ-7.1–7.8; decision 29).
// Shows the username and email (REQ-7.1) and forms to change them and the
// password (REQ-7.2–7.4), the unit preference (REQ-7.8), and a link to delete
// the account (REQ-7.5).

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { getProfile } from '@/lib/accounts'
import { getCurrentUser } from '@/lib/auth/session'
import { UNIT_SYSTEM_LABELS, UNIT_SYSTEMS, type UnitSystem } from '@/lib/units'
import { cancelEmailChangeAction, saveUnitPreferenceAction } from './actions'
import { EmailForm, PasswordForm, UsernameForm } from './forms'

export const metadata: Metadata = { title: 'Profile' }

type SearchParams = Promise<Record<string, string | string[] | undefined>>

const UNIT_HINTS: Record<UnitSystem, string> = {
  original: 'Show each recipe in the units it was written in.',
  us: 'Cups, tablespoons, ounces, pounds, and °F.',
  metric: 'Millilitres, litres, grams, kilograms, and °C.',
}

// After a change, the page reloads with ?saved=… and says what happened (NFR-19).
const SAVED: Record<string, { ok: boolean; text: string }> = {
  username: { ok: true, text: 'Your username was changed.' },
  email: {
    ok: true,
    text: 'We sent a link to your new email address. Your email changes when you use it, within 24 hours. Until then, keep using your current email.',
  },
  'email-not-sent': {
    ok: false,
    text: 'Your email change was started, but the confirmation email couldn’t be sent. Our email service may be down. Try again later.',
  },
  'email-cancelled': { ok: true, text: 'The email change was cancelled. Its link no longer works.' },
  password: { ok: true, text: 'Your password was changed. Any other browsers logged in to your account were logged out.' },
  error: { ok: false, text: 'That change wasn’t saved. The account database didn’t respond. Please try again in a moment.' },
}

const memberSince = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })

export default function ProfilePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <section className="narrow">
      <h1>Profile</h1>
      <Suspense fallback={<p className="loading" role="status">Loading…</p>}>
        <ProfileContent searchParams={searchParams} />
      </Suspense>
    </section>
  )
}

async function ProfileContent({ searchParams }: { searchParams: SearchParams }) {
  const [user, query] = await Promise.all([getCurrentUser(), searchParams])
  if (!user) redirect(`/login?next=${encodeURIComponent('/profile')}`)

  let profile: Awaited<ReturnType<typeof getProfile>>
  try {
    profile = await getProfile(user.userId)
  } catch (err) {
    console.error('Loading the profile failed:', err)
    return (
      <p className="notice notice-error" role="alert">
        Your profile couldn’t be loaded. The account database didn’t respond. Please reload the page in a moment.
      </p>
    )
  }
  if (!profile) redirect(`/login?next=${encodeURIComponent('/profile')}`)

  const saved = typeof query.saved === 'string' ? SAVED[query.saved] : undefined
  const hoursLeft = profile.pendingEmail?.hoursLeft ?? 0 // worked out by the database: no clock reads during render

  return (
    <>
      {saved && (
        <p className={`notice ${saved.ok ? 'notice-ok' : 'notice-error'}`} role={saved.ok ? 'status' : 'alert'}>
          {saved.text}
        </p>
      )}

      {/* REQ-7.1 */}
      <dl className="profile-summary">
        <dt>Username</dt>
        <dd>{profile.username}</dd>
        <dt>Email</dt>
        <dd>{profile.email}</dd>
        <dt>Member since</dt>
        <dd>{memberSince.format(new Date(profile.createdAt))}</dd>
      </dl>

      {profile.pendingEmail && (
        <div className="notice" role="status">
          <p>
            Waiting for you to confirm <strong>{profile.pendingEmail.email}</strong>. Use the link we sent there within about{' '}
            {hoursLeft} {hoursLeft === 1 ? 'hour' : 'hours'}, or the change is dropped.
          </p>
          <form action={cancelEmailChangeAction}>
            <button type="submit" className="link-button">
              Cancel the email change
            </button>
          </form>
        </div>
      )}

      <UsernameForm username={profile.username} />
      <EmailForm />
      <PasswordForm />

      {query.units === 'saved' && (
        <p className="notice notice-ok" role="status">
          Your unit preference was saved.
        </p>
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

      <form action={saveUnitPreferenceAction} className="unit-preference-form form-small">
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

      <div className="profile-danger">
        <h2>Delete account</h2>
        <p>Permanently delete your account and every recipe in your Library.</p>
        <p>
          <Link href="/profile/delete">Delete my account…</Link>
        </p>
      </div>
    </>
  )
}
