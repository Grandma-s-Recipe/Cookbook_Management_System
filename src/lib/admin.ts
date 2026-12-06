// Admin console service (SRS §4.6 · UC-6 · REQ-6.1–6.4 · NFR-8, NFR-29; decision 30).
//
// No Next.js APIs in here; the admin pages and actions check the admin role
// (REQ-9.6) and call these. Every change refuses the admin's own account
// (UC-6 A1), so the site can't lose its last admin by accident.

import { deleteAccountData } from '@/lib/accounts'
import { appDb } from '@/lib/db'

// --- Accounts (REQ-6.1–6.3) ----------------------------------------------------------

export type AccountStatus = 'active' | 'disabled' | 'unverified'
export type Role = 'home_cook' | 'admin'

export type AccountRow = {
  userId: string
  username: string
  email: string
  role: Role
  status: AccountStatus
  recipes: number
  createdAt: string
}

export const ACCOUNT_LIST_LIMIT = 500

function statusOf(row: Record<string, unknown>): AccountStatus {
  if (row.is_disabled) return 'disabled'
  return row.is_verified ? 'active' : 'unverified'
}

/** REQ-6.1: every account (newest first), optionally only those whose username or email contains `search`. */
export async function listAccounts(search = ''): Promise<{ accounts: AccountRow[]; more: boolean }> {
  const like = `%${search.trim().toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  const rows = await appDb()`
    select u.user_id, u.username, u.email, u.role, u.is_disabled, u.is_verified, u.created_at,
           coalesce(c.recipes, 0) as recipes
    from app.users u
    left join app.recipe_counts() c on c.owner_id = u.user_id
    where lower(u.username) like ${like} or lower(u.email) like ${like}
    order by u.created_at desc
    limit ${ACCOUNT_LIST_LIMIT + 1}`
  return {
    accounts: rows.slice(0, ACCOUNT_LIST_LIMIT).map((r) => ({
      userId: r.user_id,
      username: r.username,
      email: r.email,
      role: r.role,
      status: statusOf(r),
      recipes: r.recipes,
      createdAt: new Date(r.created_at).toISOString(),
    })),
    more: rows.length > ACCOUNT_LIST_LIMIT,
  }
}

/** One account, for a confirmation page. */
export async function getAccount(userId: string): Promise<AccountRow | null> {
  const [r] = await appDb()`
    select u.user_id, u.username, u.email, u.role, u.is_disabled, u.is_verified, u.created_at,
           coalesce((select c.recipes from app.recipe_counts() c where c.owner_id = u.user_id), 0) as recipes
    from app.users u
    where u.user_id = ${userId}`
  if (!r) return null
  return {
    userId: r.user_id,
    username: r.username,
    email: r.email,
    role: r.role,
    status: statusOf(r),
    recipes: r.recipes,
    createdAt: new Date(r.created_at).toISOString(),
  }
}

export type AdminResult = { ok: true; username: string } | { ok: false; code: 'own' | 'missing'; error: string }

const OWN_ACCOUNT =
  'You can’t disable, delete, or demote your own account here, so the site always keeps an admin. Ask another admin to do it.'
const NOT_FOUND = 'That account couldn’t be found. It may have just been deleted. Reload the console.'

/**
 * REQ-6.2: disable or re-enable an account. A disabled account can't log in
 * (checkLogin) and its sessions end at once; its recipes are kept.
 */
export async function setAccountDisabled(adminId: string, userId: string, disabled: boolean): Promise<AdminResult> {
  if (adminId === userId) return { ok: false, code: 'own', error: OWN_ACCOUNT }
  const [rows] = await appDb().transaction([
    appDb()`update app.users set is_disabled = ${disabled} where user_id = ${userId} returning username`,
    disabled ? appDb()`delete from app.session where user_id = ${userId}` : appDb()`select 1`,
  ])
  return rows.length ? { ok: true, username: rows[0].username } : { ok: false, code: 'missing', error: NOT_FOUND }
}

/** UC-6: make an account an admin or a home cook. */
export async function setAccountRole(adminId: string, userId: string, role: Role): Promise<AdminResult> {
  if (adminId === userId) return { ok: false, code: 'own', error: OWN_ACCOUNT }
  const rows = await appDb()`update app.users set role = ${role} where user_id = ${userId} returning username`
  return rows.length ? { ok: true, username: rows[0].username } : { ok: false, code: 'missing', error: NOT_FOUND }
}

/**
 * REQ-6.3: delete an account and its data as in REQ-7.5. Returns the account's
 * own photo files for the caller to delete from storage.
 */
export async function adminDeleteAccount(
  adminId: string,
  userId: string,
): Promise<{ ok: true; username: string; photoUrls: string[] } | Extract<AdminResult, { ok: false }>> {
  if (adminId === userId) return { ok: false, code: 'own', error: OWN_ACCOUNT }
  const account = await getAccount(userId)
  if (!account) return { ok: false, code: 'missing', error: NOT_FOUND }
  const result = await deleteAccountData(userId)
  if (!result.deleted) return { ok: false, code: 'missing', error: NOT_FOUND }
  return { ok: true, username: account.username, photoUrls: result.photoUrls }
}

// --- Settings (NFR-29) ------------------------------------------------------------------

export type UsageSettings = {
  recipeCap: number // BR-10
  recipeWarningAt: number // REQ-10.6
  storageWarningPercent: number // REQ-6.4, NFR-8
}

export const SETTING_KEYS = {
  recipeCap: 'recipe_cap',
  recipeWarningAt: 'recipe_warning_at',
  storageWarningPercent: 'storage_warning_percent',
} as const

export const DEFAULT_SETTINGS: UsageSettings = { recipeCap: 100, recipeWarningAt: 90, storageWarningPercent: 80 }
export const MAX_RECIPE_CAP = 10_000

export async function getUsageSettings(): Promise<UsageSettings> {
  const keys: string[] = Object.values(SETTING_KEYS)
  const rows = await appDb()`select key, value from app.settings where key = any(${keys}::text[])`
  const value = (key: string, fallback: number) => {
    const n = Number(rows.find((r) => r.key === key)?.value)
    return Number.isInteger(n) ? n : fallback
  }
  return {
    recipeCap: value(SETTING_KEYS.recipeCap, DEFAULT_SETTINGS.recipeCap),
    recipeWarningAt: value(SETTING_KEYS.recipeWarningAt, DEFAULT_SETTINGS.recipeWarningAt),
    storageWarningPercent: value(SETTING_KEYS.storageWarningPercent, DEFAULT_SETTINGS.storageWarningPercent),
  }
}

export type SettingsErrors = Partial<Record<keyof UsageSettings, string>>

/** Check the settings form. Whole numbers only; the warning must come before the limit. */
export function parseUsageSettings(input: Record<keyof UsageSettings, string>): { ok: true; settings: UsageSettings } | { ok: false; errors: SettingsErrors } {
  const errors: SettingsErrors = {}
  const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN)
  const recipeCap = whole(input.recipeCap)
  const recipeWarningAt = whole(input.recipeWarningAt)
  const storageWarningPercent = whole(input.storageWarningPercent)
  if (!(recipeCap >= 1 && recipeCap <= MAX_RECIPE_CAP)) {
    errors.recipeCap = `The recipe limit must be a whole number from 1 to ${MAX_RECIPE_CAP}. Enter a number in that range.`
  }
  if (!(recipeWarningAt >= 1)) {
    errors.recipeWarningAt = 'The warning level must be a whole number of recipes, 1 or more. Enter a number.'
  } else if (!errors.recipeCap && recipeWarningAt > recipeCap) {
    errors.recipeWarningAt = 'The warning level can’t be above the recipe limit, or it would never show. Enter a smaller number.'
  }
  if (!(storageWarningPercent >= 1 && storageWarningPercent <= 100)) {
    errors.storageWarningPercent = 'The storage warning must be a whole percentage from 1 to 100. Enter a number in that range.'
  }
  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, settings: { recipeCap, recipeWarningAt, storageWarningPercent } }
}

/** NFR-29: change the limits; they apply at once, with no redeploy (the cap trigger reads them too). */
export async function saveUsageSettings(settings: UsageSettings): Promise<void> {
  const save = (key: string, value: number) =>
    appDb()`insert into app.settings (key, value, updated_at) values (${key}, ${JSON.stringify(value)}::jsonb, now())
            on conflict (key) do update set value = excluded.value, updated_at = now()`
  await appDb().transaction([
    save(SETTING_KEYS.recipeCap, settings.recipeCap),
    save(SETTING_KEYS.recipeWarningAt, settings.recipeWarningAt),
    save(SETTING_KEYS.storageWarningPercent, settings.storageWarningPercent),
  ])
}

// --- Storage (REQ-6.4, NFR-8) -------------------------------------------------------------

const MB = 1024 * 1024
/** The free plans' limits (REQ-6.4): Neon 0.5 GB, Vercel Blob 1 GB. */
export const DATABASE_LIMIT_BYTES = 512 * MB
export const PHOTO_LIMIT_BYTES = 1024 * MB
const PHOTO_STORAGE_KEY = 'photo_storage' // { bytes, files, checkedAt }, saved when the admin checks

export type StorageLine = { usedBytes: number; limitBytes: number; percent: number; warn: boolean }

/** How full one store is, and whether it's at or over the warning level (UC-6 A3). */
export function storageLine(usedBytes: number, limitBytes: number, warningPercent: number): StorageLine {
  const percent = limitBytes > 0 ? (usedBytes / limitBytes) * 100 : 0
  return { usedBytes, limitBytes, percent, warn: percent >= warningPercent }
}

export type StorageUsage = {
  database: StorageLine
  photos: (StorageLine & { files: number; checkedAt: string }) | null // null until first checked
  warningPercent: number
}

/**
 * REQ-6.4: database size now, and photo storage as last measured. Photos are
 * measured only when the admin asks (savePhotoStorage), because listing Blob
 * files uses up the free plan's monthly operations.
 */
export async function getStorageUsage(warningPercent: number): Promise<StorageUsage> {
  const [[db], saved] = await Promise.all([
    appDb()`select pg_database_size(current_database())::bigint as bytes`,
    appDb()`select value from app.settings where key = ${PHOTO_STORAGE_KEY}`,
  ])
  const photo = saved[0]?.value as { bytes?: number; files?: number; checkedAt?: string } | undefined
  return {
    database: storageLine(Number(db.bytes), DATABASE_LIMIT_BYTES, warningPercent),
    photos:
      photo && typeof photo.bytes === 'number' && photo.checkedAt
        ? { ...storageLine(photo.bytes, PHOTO_LIMIT_BYTES, warningPercent), files: photo.files ?? 0, checkedAt: photo.checkedAt }
        : null,
    warningPercent,
  }
}

/** Remember a photo storage measurement (see measurePhotoStorage in photos/store.ts). */
export async function savePhotoStorage(bytes: number, files: number): Promise<void> {
  const value = JSON.stringify({ bytes, files, checkedAt: new Date().toISOString() })
  await appDb()`insert into app.settings (key, value, updated_at) values (${PHOTO_STORAGE_KEY}, ${value}::jsonb, now())
                on conflict (key) do update set value = excluded.value, updated_at = now()`
}

/** "12.3 MB", "512 MB", "1 GB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * MB) return `${Number((bytes / (1024 * MB)).toFixed(2))} GB`
  if (bytes >= MB) return `${Number((bytes / MB).toFixed(1))} MB`
  return `${Math.ceil(bytes / 1024)} KB`
}
