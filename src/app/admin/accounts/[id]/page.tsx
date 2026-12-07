// Confirm disabling or deleting an account: /admin/accounts/<id>?action=disable|delete
// (UC-6 steps 3–4, A1, A2 · REQ-6.2, REQ-6.3; decision 30). Admins only.
// Cancelling just goes back to the console, so nothing changes (A2).

import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { getAccount } from '@/lib/admin'
import { isUuid } from '@/lib/db'
import { deleteAccountAdminAction, setDisabledAction } from '../../actions'
import { requireAdminPage } from '../../guard'

export const metadata: Metadata = { title: 'Confirm account change' }

type Params = Promise<{ id: string }>
type SearchParams = Promise<Record<string, string | string[] | undefined>>

export default function ConfirmAccountPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <section className="narrow">
      <Suspense fallback={<p className="loading" role="status">Loading…</p>}>
        <ConfirmContent params={params} searchParams={searchParams} />
      </Suspense>
    </section>
  )
}

async function ConfirmContent({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  const admin = await requireAdminPage(`/admin/accounts/${id}`)
  const action = query.action === 'delete' ? 'delete' : query.action === 'disable' ? 'disable' : null
  if (!action || !isUuid(id)) notFound()

  const account = await getAccount(id)
  if (!account) {
    return (
      <>
        <h1>Account not found</h1>
        <p className="notice notice-error" role="alert">
          That account couldn’t be found. It may have just been deleted. <Link href="/admin">Back to the console</Link>
        </p>
      </>
    )
  }

  if (account.userId === admin.userId) {
    // UC-6 A1
    return (
      <>
        <h1>That’s your account</h1>
        <p className="notice notice-error" role="alert">
          You can’t {action} your own account from the console, so the site always keeps an admin. Ask another admin to do it.
        </p>
        <p>
          <Link href="/admin">Back to the console</Link>
        </p>
      </>
    )
  }

  const details = (
    <dl className="profile-summary">
      <dt>Username</dt>
      <dd>{account.username}</dd>
      <dt>Email</dt>
      <dd>{account.email}</dd>
      <dt>Role</dt>
      <dd>{account.role === 'admin' ? 'Admin' : 'Home cook'}</dd>
      <dt>Recipes</dt>
      <dd>{account.recipes}</dd>
    </dl>
  )

  if (action === 'disable') {
    return (
      <>
        <h1>Disable {account.username}?</h1>
        {details}
        <p className="notice">
          They’ll be logged out at once and can’t log in until an admin re-enables the account. Their recipes are kept (REQ-6.2).
        </p>
        <form action={setDisabledAction} className="actions">
          <input type="hidden" name="userId" value={account.userId} />
          <input type="hidden" name="disabled" value="1" />
          <button type="submit" className="danger">
            Disable account
          </button>
          <Link href="/admin">Cancel</Link>
        </form>
      </>
    )
  }

  return (
    <>
      <h1>Delete {account.username}?</h1>
      {details}
      <p className="notice notice-error" role="note">
        This permanently deletes the account and all {account.recipes} {account.recipes === 1 ? 'recipe' : 'recipes'} in its
        Library, with their photos. It can’t be undone. The data leaves the live database at once, and the backups within 7 days.
      </p>
      <form action={deleteAccountAdminAction} className="actions">
        <input type="hidden" name="userId" value={account.userId} />
        <button type="submit" className="danger">
          Delete account
        </button>
        <Link href="/admin">Cancel</Link>
      </form>
    </>
  )
}
