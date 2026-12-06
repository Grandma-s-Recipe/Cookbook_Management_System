// Right side of the header: who is logged in, and Log out (REQ-9.3), or Log in / Sign up.
// Reads the session cookie, so the layout wraps it in <Suspense>.

import Link from 'next/link'
import { logoutAction } from '@/app/(auth)/actions'
import { getCurrentUser, type CurrentUser } from '@/lib/auth/session'

export async function UserMenu() {
  let user: CurrentUser | null
  try {
    user = await getCurrentUser()
  } catch (err) {
    // Don't take the whole layout down with it; the page below explains the problem (NFR-24).
    console.error('Checking the login failed:', err)
    return (
      <div className="user-menu">
        <span className="signed-in">Login status unavailable right now</span>
      </div>
    )
  }
  if (!user) {
    return (
      <div className="user-menu">
        <Link href="/login">Log in</Link>
        <Link href="/signup" className="button-link">Sign up</Link>
      </div>
    )
  }
  return (
    <div className="user-menu">
      <span className="signed-in">
        Signed in as <strong>{user.username}</strong>
        {user.role === 'admin' && ' (admin)'}
      </span>
      {/* REQ-9.6: only admins see the way to the console. */}
      {user.role === 'admin' && (
        <Link href="/admin" className="admin-link">
          Admin
        </Link>
      )}
      <form action={logoutAction}>
        <button type="submit" className="link-button">Log out</button>
      </form>
    </div>
  )
}
