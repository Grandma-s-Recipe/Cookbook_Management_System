// Admin-only pages and actions (REQ-9.6; decision 30).

import { notFound, redirect } from 'next/navigation'
import { getCurrentUser, type CurrentUser } from '@/lib/auth/session'

/**
 * For admin pages: logged-out visitors are sent to log in; anyone else who isn't
 * an admin gets "not found", so the console doesn't even show it exists.
 */
export async function requireAdminPage(path: string): Promise<CurrentUser> {
  const user = await getCurrentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`)
  if (user.role !== 'admin') notFound()
  return user
}

/** For admin actions: the same check, re-done on every request (a hidden button is not a lock). */
export async function requireAdminAction(): Promise<CurrentUser> {
  const user = await getCurrentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent('/admin')}`)
  if (user.role !== 'admin') redirect('/')
  return user
}
