import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = { title: 'Account deleted' }

// UC-7 A2: shown after an account is deleted (REQ-7.5).
export default function AccountDeletedPage() {
  return (
    <section className="narrow">
      <h1>Your account was deleted</h1>
      <p className="notice notice-ok" role="status">
        Your account and all its recipes and photos are gone, and you’ve been logged out. Copies in our backups are removed
        within 7 days.
      </p>
      <p>
        You can still <Link href="/catalog">browse the catalog</Link>, or <Link href="/signup">make a new account</Link>{' '}
        any time.
      </p>
    </section>
  )
}
