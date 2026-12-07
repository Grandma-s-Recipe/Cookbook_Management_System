// Admin console: /admin (SRS §4.6 · UC-6 · REQ-6.1–6.4 · REQ-9.6 · NFR-8, NFR-29; decision 30).
// Admins only; anyone else gets "not found". Shows storage against the free
// limits, the usage limits, and every account with its status and recipe count.

import type { Metadata } from 'next'
import Form from 'next/form'
import Link from 'next/link'
import { Suspense } from 'react'
import {
  formatBytes,
  getStorageUsage,
  getUsageSettings,
  listAccounts,
  type AccountRow,
  type StorageLine,
} from '@/lib/admin'
import { checkPhotoStorageAction, setDisabledAction, setRoleAction } from './actions'
import { SettingsForm } from './forms'
import { requireAdminPage } from './guard'

export const metadata: Metadata = { title: 'Admin console' }

type SearchParams = Promise<Record<string, string | string[] | undefined>>

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? (v[0] ?? '') : (v ?? ''))

// After a change the console reloads with ?done=… (and the account's name) or ?error=… (NFR-19).
const DONE: Record<string, (name: string) => string> = {
  disabled: (n) => `${n} was disabled and logged out. Their recipes are kept.`,
  enabled: (n) => `${n} was re-enabled and can log in again.`,
  promoted: (n) => `${n} is now an admin.`,
  demoted: (n) => `${n} is now a home cook.`,
  deleted: (n) => `${n} and all their recipes and photos were deleted.`,
  settings: () => 'The usage limits were saved. They apply straight away.',
  photos: () => 'Photo storage was measured.',
}
const ERRORS: Record<string, string> = {
  own: 'You can’t disable, delete, or demote your own account here, so the site always keeps an admin. Ask another admin to do it.',
  missing: 'That account couldn’t be found. It may have just been deleted. The list below is up to date.',
  db: 'Nothing was changed. The database didn’t respond. Please try again in a moment.',
  photos: 'Photo storage couldn’t be measured. Vercel Blob didn’t respond, or BLOB_READ_WRITE_TOKEN is missing. Try again later.',
}

const STATUS_LABEL: Record<AccountRow['status'], string> = { active: 'Active', disabled: 'Disabled', unverified: 'Not verified' }
const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })
const when = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })

export default function AdminPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <section>
      <h1>Admin console</h1>
      <p>
        <Link href="/admin/catalog">Catalog curation</Link>: failed imports, flagged recipes, and editing or removing catalog recipes.
        <br />
        <Link href="/admin/import">Import a recipe by URL</Link>: add a recipe page to the catalog, after a preview.
      </p>
      <Suspense fallback={<p className="loading" role="status">Loading…</p>}>
        <AdminContent searchParams={searchParams} />
      </Suspense>
    </section>
  )
}

function StorageMeter({ label, line, note }: { label: string; line: StorageLine; note?: string }) {
  return (
    <div className="storage-line">
      <p>
        <strong>{label}:</strong> {formatBytes(line.usedBytes)} of {formatBytes(line.limitBytes)} ({line.percent.toFixed(1)}%)
        {note && <span className="hint"> {note}</span>}
      </p>
      <meter min={0} max={100} value={Math.min(100, line.percent)} aria-label={`${label} used`} />
    </div>
  )
}

async function AdminContent({ searchParams }: { searchParams: SearchParams }) {
  const admin = await requireAdminPage('/admin')
  const query = await searchParams
  const search = one(query.q).slice(0, 100)

  let data: {
    settings: Awaited<ReturnType<typeof getUsageSettings>>
    storage: Awaited<ReturnType<typeof getStorageUsage>>
    list: Awaited<ReturnType<typeof listAccounts>>
  }
  try {
    const settings = await getUsageSettings()
    const [storage, list] = await Promise.all([getStorageUsage(settings.storageWarningPercent), listAccounts(search)])
    data = { settings, storage, list }
  } catch (err) {
    console.error('Loading the admin console failed:', err)
    return (
      <p className="notice notice-error" role="alert">
        The console couldn’t be loaded. The database didn’t respond. Please reload the page in a moment.
      </p>
    )
  }
  const { settings, storage, list } = data

  const doneKind = one(query.done)
  const doneText = DONE[doneKind]?.(one(query.name).slice(0, 40) || 'The account')
  const errorText = ERRORS[one(query.error)]
  const warnings = [
    storage.database.warn && `The database is at ${storage.database.percent.toFixed(0)}% of Neon’s free 0.5 GB.`,
    storage.photos?.warn && `Photo storage is at ${storage.photos.percent.toFixed(0)}% of Vercel Blob’s free 1 GB.`,
  ].filter(Boolean)

  return (
    <>
      {doneText && (
        <p className="notice notice-ok" role="status">
          {doneText}
        </p>
      )}
      {errorText && (
        <p className="notice notice-error" role="alert">
          {errorText}
        </p>
      )}

      {/* REQ-6.4, NFR-8, UC-6 A3 */}
      <section aria-labelledby="storage-heading" className="admin-panel">
        <h2 id="storage-heading">Storage</h2>
        {warnings.length > 0 && (
          <div className="notice notice-error" role="alert">
            {warnings.map((w) => (
              <p key={String(w)}>
                {w} Over {storage.warningPercent}% is the warning level (NFR-8). Clean up or plan for more space.
              </p>
            ))}
          </div>
        )}
        <StorageMeter label="Database" line={storage.database} />
        {storage.photos ? (
          <StorageMeter
            label="Photos"
            line={storage.photos}
            note={`${storage.photos.files} files, measured ${when.format(new Date(storage.photos.checkedAt))} UTC.`}
          />
        ) : (
          <p>
            <strong>Photos:</strong> not measured yet.
          </p>
        )}
        <form action={checkPhotoStorageAction}>
          <button type="submit" className="secondary">
            Measure photo storage now
          </button>
        </form>
        <p className="hint">
          Measuring lists every photo file, which uses some of Vercel Blob’s free monthly operations, so it only happens when you ask.
        </p>
      </section>

      <SettingsForm current={settings} />

      {/* REQ-6.1–6.3 */}
      <section aria-labelledby="accounts-heading" className="admin-panel">
        <h2 id="accounts-heading">Accounts</h2>
        <Form action="/admin" className="search-row">
          <label htmlFor="account-search" className="visually-hidden">
            Search accounts
          </label>
          <input id="account-search" name="q" type="search" placeholder="Username or email" defaultValue={search} />
          <button type="submit">Search</button>
          {search && <Link href="/admin">Show all</Link>}
        </Form>
        <p className="hint">
          {list.accounts.length} {list.accounts.length === 1 ? 'account' : 'accounts'}
          {search ? ` matching “${search}”` : ''}
          {list.more ? ' (only the newest are shown; search to find others)' : ''}.
        </p>
        {/* Scrolls sideways on narrow screens; focusable so keyboard users can scroll it too. */}
        <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="accounts-heading">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Username</th>
                <th scope="col">Email</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Recipes</th>
                <th scope="col">Joined</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.accounts.map((a) => (
                <tr key={a.userId}>
                  <th scope="row">{a.username}</th>
                  <td>{a.email}</td>
                  <td>{a.role === 'admin' ? 'Admin' : 'Home cook'}</td>
                  <td>
                    <span className={`label${a.status === 'disabled' ? ' label-modified' : ''}`}>{STATUS_LABEL[a.status]}</span>
                  </td>
                  <td>
                    {a.recipes}
                    {a.recipes >= settings.recipeCap && <span className="hint"> (full)</span>}
                  </td>
                  <td>{day.format(new Date(a.createdAt))}</td>
                  <td>
                    {a.userId === admin.userId ? (
                      <span className="hint">You</span>
                    ) : (
                      <div className="row-actions">
                        {a.status === 'disabled' ? (
                          <form action={setDisabledAction}>
                            <input type="hidden" name="userId" value={a.userId} />
                            <input type="hidden" name="disabled" value="0" />
                            <button type="submit" className="link-button">
                              Re-enable<span className="visually-hidden"> {a.username}</span>
                            </button>
                          </form>
                        ) : (
                          <Link href={`/admin/accounts/${a.userId}?action=disable`}>
                            Disable…<span className="visually-hidden"> {a.username}</span>
                          </Link>
                        )}
                        <form action={setRoleAction}>
                          <input type="hidden" name="userId" value={a.userId} />
                          <input type="hidden" name="role" value={a.role === 'admin' ? 'home_cook' : 'admin'} />
                          <button type="submit" className="link-button">
                            {a.role === 'admin' ? 'Make home cook' : 'Make admin'}
                            <span className="visually-hidden"> {a.username}</span>
                          </button>
                        </form>
                        <Link href={`/admin/accounts/${a.userId}?action=delete`}>
                          Delete…<span className="visually-hidden"> {a.username}</span>
                        </Link>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
