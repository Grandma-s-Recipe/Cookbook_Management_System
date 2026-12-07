// Delete account: /profile/delete (REQ-7.5, REQ-7.6, UC-7 A2; decision 29).
// Says exactly what will go, then asks for a tick and the current password.

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { getCurrentUser } from '@/lib/auth/session'
import { getLibraryUsage } from '@/lib/library'
import { DeleteAccountForm } from '../forms'

export const metadata: Metadata = { title: 'Delete account' }

export default function DeleteAccountPage() {
  return (
    <section className="narrow">
      <h1>Delete your account</h1>
      <Suspense fallback={<p className="loading" role="status">Loading…</p>}>
        <DeleteContent />
      </Suspense>
    </section>
  )
}

async function DeleteContent() {
  const user = await getCurrentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent('/profile/delete')}`)

  let count: number | null = null
  try {
    count = (await getLibraryUsage(user.userId)).used
  } catch (err) {
    console.error('Counting recipes failed:', err) // the page still works without the number
  }

  return (
    <>
      <div className="notice notice-error" role="note">
        <p>
          This permanently deletes the account <strong>{user.username}</strong> and{' '}
          {count === null ? 'every recipe in your Library' : `all ${count} ${count === 1 ? 'recipe' : 'recipes'} in your Library`}:
          saved copies, private recipes, notes, tags, and your photos. It can’t be undone.
        </p>
        <p>
          Catalog recipes aren’t affected. Your data leaves the live database straight away, and our backups within 7 days.
        </p>
      </div>
      <DeleteAccountForm />
    </>
  )
}
