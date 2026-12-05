import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { ConfirmEmailForm } from '@/app/profile/forms'
import { first, type SearchParams } from '../params'

export const metadata: Metadata = { title: 'Confirm your new email' }

// REQ-7.3: the link emailed to a new address opens this page, and the user clicks
// a button to confirm. As with /verify, using the link on page load would let
// email scanners that "preview" links use it up.
export default function ConfirmEmailPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <section className="narrow">
      <h1>Confirm your new email</h1>
      <Suspense fallback={null}>
        <ConfirmContent searchParams={searchParams} />
      </Suspense>
    </section>
  )
}

async function ConfirmContent({ searchParams }: { searchParams: SearchParams }) {
  const token = first((await searchParams).token)
  if (!token) {
    return (
      <p className="notice notice-error" role="alert">
        This page needs the link from your confirmation email. Open the link from the email, or start the change again from
        your <Link href="/profile">profile</Link>.
      </p>
    )
  }
  return (
    <>
      <p>Confirm this address to make it your Forkful email. You’ll use it to log in from now on.</p>
      <ConfirmEmailForm token={token} />
    </>
  )
}
