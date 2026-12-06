// Any address that doesn't exist, and admin pages for anyone who isn't an admin (REQ-9.6).
// Replaces Next's default page, which ignores the site's colors.

import Link from 'next/link'

export default function NotFound() {
  return (
    <section className="narrow">
      <h1>Page not found</h1>
      <p>There’s no page at this address. The link may be old or mistyped.</p>
      <p className="actions">
        <Link href="/catalog" className="button-link">Search recipes</Link>
        <Link href="/">Go to the home page</Link>
      </p>
    </section>
  )
}
