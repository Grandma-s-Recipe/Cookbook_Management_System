/** @jest-environment node */
// Admin console (UC-6 · REQ-6.1–6.4 · NFR-8, NFR-29).
//
// The pure parts always run. The database parts use the Neon "test" branch as
// forkful_app and are skipped when DATABASE_URL_TEST isn't set (see README →
// Testing). They need db/schema.sql (with app.recipe_counts()) run on the test
// branch first. Users are named admintest_… and deleted at the end; the usage
// limits are put back to 100 / 90 / 80.

import { randomBytes, randomUUID } from 'node:crypto'
import { checkLogin } from '../src/lib/accounts'
import {
  adminDeleteAccount,
  DATABASE_LIMIT_BYTES,
  DEFAULT_SETTINGS,
  formatBytes,
  getAccount,
  getStorageUsage,
  getUsageSettings,
  listAccounts,
  MAX_RECIPE_CAP,
  parseUsageSettings,
  savePhotoStorage,
  saveUsageSettings,
  setAccountDisabled,
  setAccountRole,
  storageLine,
} from '../src/lib/admin'
import { hashPassword } from '../src/lib/auth/password'
import { appDb } from '../src/lib/db'
import { createPrivateRecipe, getLibraryUsage } from '../src/lib/library'
import type { RecipeInput } from '../src/lib/recipes/form'

// --- Pure parts -------------------------------------------------------------------------

describe('usage limit settings (NFR-29)', () => {
  const form = (recipeCap: string, recipeWarningAt: string, storageWarningPercent: string) => ({ recipeCap, recipeWarningAt, storageWarningPercent })

  test('whole numbers in range are accepted', () => {
    expect(parseUsageSettings(form('100', '90', '80'))).toEqual({ ok: true, settings: { recipeCap: 100, recipeWarningAt: 90, storageWarningPercent: 80 } })
    expect(parseUsageSettings(form(' 250 ', '250', '100'))).toMatchObject({ ok: true })
  })

  test.each([
    [form('0', '1', '80'), 'recipeCap'],
    [form(String(MAX_RECIPE_CAP + 1), '90', '80'), 'recipeCap'],
    [form('10.5', '5', '80'), 'recipeCap'],
    [form('lots', '5', '80'), 'recipeCap'],
    [form('100', '101', '80'), 'recipeWarningAt'], // the warning would never show
    [form('100', '0', '80'), 'recipeWarningAt'],
    [form('100', '90', '0'), 'storageWarningPercent'],
    [form('100', '90', '101'), 'storageWarningPercent'],
  ])('%p is refused, pointing at %s', (input, field) => {
    const result = parseUsageSettings(input)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(Object.keys(result.errors)).toEqual([field])
  })
})

describe('storage against the free limits (REQ-6.4, NFR-8)', () => {
  test('warns at the warning level, not before', () => {
    expect(storageLine(400 * 1024 * 1024, DATABASE_LIMIT_BYTES, 80)).toMatchObject({ percent: 78.125, warn: false })
    expect(storageLine(410 * 1024 * 1024, DATABASE_LIMIT_BYTES, 80).warn).toBe(true)
    expect(storageLine(0, DATABASE_LIMIT_BYTES, 80)).toMatchObject({ percent: 0, warn: false })
  })

  test('sizes are shown in KB, MB, or GB', () => {
    expect(formatBytes(1500)).toBe('2 KB')
    expect(formatBytes(12.34 * 1024 * 1024)).toBe('12.3 MB')
    expect(formatBytes(DATABASE_LIMIT_BYTES)).toBe('512 MB')
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1 GB')
  })
})

// --- Database parts ---------------------------------------------------------------------------

const TEST_URL = process.env.DATABASE_URL_TEST
if (TEST_URL) {
  const real = process.env.DATABASE_URL_APP
  if (real && new URL(real).host === new URL(TEST_URL).host) {
    throw new Error('DATABASE_URL_TEST has the same host as DATABASE_URL_APP. Use the Neon test branch.')
  }
  process.env.DATABASE_URL_APP = TEST_URL // read by appDb() when it first connects
}

const PREFIX = 'admintest_'
const PASSWORD = 'admin tests 123'
const HOST = 'https://store.blob.test' // made up; nothing is fetched or deleted

async function makeUser(label: string, opts: { role?: 'home_cook' | 'admin'; verified?: boolean } = {}) {
  const suffix = randomBytes(4).toString('hex')
  const username = `${PREFIX}${label}_${suffix}`
  const [row] = await appDb()`
    insert into app.users (username, email, password_hash, is_verified, age_confirmed_at, role)
    values (${username}, ${`${PREFIX}${label}-${suffix}@example.test`}, ${await hashPassword(PASSWORD)},
            ${opts.verified ?? true}, now(), ${opts.role ?? 'home_cook'})
    returning user_id`
  return { userId: row.user_id as string, username }
}

function recipe(): RecipeInput {
  return {
    title: 'Console Stew',
    description: null,
    cuisine: null,
    servings: 2,
    prepMinutes: null,
    cookMinutes: null,
    notes: null,
    tags: [],
    ingredients: [{ quantity: 1, quantityMax: null, unit: 'cup', name: 'stock', note: null }],
    steps: ['Simmer.'],
  }
}

;(TEST_URL ? describe : describe.skip)('Admin console in the database (needs DATABASE_URL_TEST)', () => {
  let admin: { userId: string; username: string }

  beforeAll(async () => {
    await appDb()`delete from app.users where left(username, ${PREFIX.length}) = ${PREFIX}`
    admin = await makeUser('boss', { role: 'admin' })
  })

  afterAll(async () => {
    await saveUsageSettings(DEFAULT_SETTINGS)
    await appDb()`delete from app.users where left(username, ${PREFIX.length}) = ${PREFIX}`
  })

  test('lists accounts with role, status, and recipe count, and can search (REQ-6.1)', async () => {
    const cook = await makeUser('cook')
    const fresh = await makeUser('fresh', { verified: false })
    await createPrivateRecipe(cook.userId, recipe())
    await createPrivateRecipe(cook.userId, recipe())

    const { accounts } = await listAccounts(PREFIX)
    expect(accounts.find((a) => a.userId === cook.userId)).toMatchObject({ role: 'home_cook', status: 'active', recipes: 2 })
    expect(accounts.find((a) => a.userId === fresh.userId)).toMatchObject({ status: 'unverified', recipes: 0 })
    expect(accounts.find((a) => a.userId === admin.userId)).toMatchObject({ role: 'admin' })

    const one = await listAccounts(cook.username.toUpperCase())
    expect(one.accounts.map((a) => a.userId)).toEqual([cook.userId])
    expect((await listAccounts('%')).accounts.every((a) => a.username.includes('%') || a.email.includes('%'))).toBe(true) // "%" is literal
  })

  test('disabling logs the user out and blocks login, keeping recipes; re-enabling undoes it (REQ-6.2)', async () => {
    const cook = await makeUser('disable')
    await createPrivateRecipe(cook.userId, recipe())
    await appDb()`insert into app.session (user_id, token_hash, expires_at)
                  values (${cook.userId}, ${'admintest-' + randomUUID()}, now() + interval '1 hour')`

    await expect(setAccountDisabled(admin.userId, cook.userId, true)).resolves.toEqual({ ok: true, username: cook.username })
    await expect(checkLogin(cook.username, PASSWORD)).resolves.toMatchObject({ ok: false, reason: 'disabled' })
    const sessions = await appDb()`select 1 from app.session where user_id = ${cook.userId}`
    expect(sessions).toHaveLength(0)
    await expect(getAccount(cook.userId)).resolves.toMatchObject({ status: 'disabled', recipes: 1 })

    await expect(setAccountDisabled(admin.userId, cook.userId, false)).resolves.toMatchObject({ ok: true })
    await expect(checkLogin(cook.username, PASSWORD)).resolves.toMatchObject({ ok: true })
  })

  test('roles can be changed (UC-6)', async () => {
    const cook = await makeUser('role')
    await expect(setAccountRole(admin.userId, cook.userId, 'admin')).resolves.toMatchObject({ ok: true })
    await expect(getAccount(cook.userId)).resolves.toMatchObject({ role: 'admin' })
    await expect(setAccountRole(admin.userId, cook.userId, 'home_cook')).resolves.toMatchObject({ ok: true })
    await expect(getAccount(cook.userId)).resolves.toMatchObject({ role: 'home_cook' })
  })

  test('an admin can’t disable, demote, or delete their own account (UC-6 A1)', async () => {
    await expect(setAccountDisabled(admin.userId, admin.userId, true)).resolves.toMatchObject({ ok: false, code: 'own' })
    await expect(setAccountRole(admin.userId, admin.userId, 'home_cook')).resolves.toMatchObject({ ok: false, code: 'own' })
    await expect(adminDeleteAccount(admin.userId, admin.userId)).resolves.toMatchObject({ ok: false, code: 'own' })
    await expect(getAccount(admin.userId)).resolves.toMatchObject({ role: 'admin', status: 'active' })
  })

  test('deleting removes the account and its recipes, listing its own photos (REQ-6.3)', async () => {
    const cook = await makeUser('delete')
    const photo = { url: `${HOST}/recipes/${cook.userId}/p.webp`, thumbUrl: `${HOST}/recipes/${cook.userId}/p-thumb.webp` }
    await createPrivateRecipe(cook.userId, recipe(), photo)

    await expect(adminDeleteAccount(admin.userId, cook.userId)).resolves.toEqual({
      ok: true,
      username: cook.username,
      photoUrls: [photo.url, photo.thumbUrl],
    })
    await expect(getAccount(cook.userId)).resolves.toBeNull()
    await expect(adminDeleteAccount(admin.userId, cook.userId)).resolves.toMatchObject({ ok: false, code: 'missing' })
  })

  test('changed limits apply at once, without a redeploy (NFR-29)', async () => {
    const cook = await makeUser('limits')
    await createPrivateRecipe(cook.userId, recipe())
    try {
      await saveUsageSettings({ recipeCap: 1, recipeWarningAt: 1, storageWarningPercent: 50 })
      await expect(getUsageSettings()).resolves.toEqual({ recipeCap: 1, recipeWarningAt: 1, storageWarningPercent: 50 })
      await expect(getLibraryUsage(cook.userId)).resolves.toMatchObject({ cap: 1, full: true })
      await expect(createPrivateRecipe(cook.userId, recipe())).rejects.toThrow(/Library is full/) // the database trigger reads it too
    } finally {
      await saveUsageSettings(DEFAULT_SETTINGS)
    }
    await expect(getLibraryUsage(cook.userId)).resolves.toMatchObject({ cap: 100, warningAt: 90, full: false })
  })

  test('storage shows the database size, and photo storage once measured (REQ-6.4)', async () => {
    await savePhotoStorage(5 * 1024 * 1024, 42)
    const usage = await getStorageUsage(80)
    expect(usage.database.usedBytes).toBeGreaterThan(0)
    expect(usage.database.limitBytes).toBe(DATABASE_LIMIT_BYTES)
    expect(usage.photos).toMatchObject({ usedBytes: 5 * 1024 * 1024, files: 42, warn: false })
  })
})
