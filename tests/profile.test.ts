/** @jest-environment node */
// The profile: username, email, and password changes, and deleting an account
// (REQ-7.1–7.7, UC-7 including A1–A3).
//
// Uses the Neon "test" branch as forkful_app; skipped when DATABASE_URL_TEST
// isn't set (see README → Testing). Creates users named proftest_… and deletes
// them at the end. Emails aren't sent: without BREVO_API_KEY they're printed, and
// the printing is silenced here.

import { randomBytes, randomUUID } from 'node:crypto'
import {
  cancelEmailChange,
  changePassword,
  changeUsername,
  checkLogin,
  confirmEmailChange,
  deleteAccount,
  deleteAccountData,
  getProfile,
  requestEmailChange,
  startEmailChange,
} from '../src/lib/accounts'
import { hashPassword } from '../src/lib/auth/password'
import { appDb, asUser } from '../src/lib/db'
import { createPrivateRecipe, saveCopy } from '../src/lib/library'
import type { RecipeInput } from '../src/lib/recipes/form'
import type { RecipeView } from '../src/lib/recipes/view'

const TEST_URL = process.env.DATABASE_URL_TEST
if (TEST_URL) {
  const real = process.env.DATABASE_URL_APP
  if (real && new URL(real).host === new URL(TEST_URL).host) {
    throw new Error('DATABASE_URL_TEST has the same host as DATABASE_URL_APP. Use the Neon test branch.')
  }
  process.env.DATABASE_URL_APP = TEST_URL // read by appDb() when it first connects
}
// Email links are stored as HMACs keyed with SESSION_SECRET; any long value works for tests.
process.env.SESSION_SECRET ??= 'profile-tests-only-secret-0123456789abcdef'

const PREFIX = 'proftest_'
const PASSWORD = 'correct horse 42'
const HOST = 'https://store.blob.test' // made up; nothing is fetched or deleted

type TestUser = { userId: string; username: string; email: string }

async function makeUser(label: string, role: 'home_cook' | 'admin' = 'home_cook'): Promise<TestUser> {
  const suffix = randomBytes(4).toString('hex')
  const username = `${PREFIX}${label}_${suffix}`
  const email = `${PREFIX}${label}-${suffix}@example.test`
  const [row] = await appDb()`
    insert into app.users (username, email, password_hash, is_verified, age_confirmed_at, role)
    values (${username}, ${email}, ${await hashPassword(PASSWORD)}, true, now(), ${role})
    returning user_id`
  return { userId: row.user_id, username, email }
}

const freshEmail = (label: string) => `${PREFIX}${label}-${randomBytes(4).toString('hex')}@example.test`

function recipe(): RecipeInput {
  return {
    title: 'Goodbye Soup',
    description: null,
    cuisine: null,
    servings: 2,
    prepMinutes: null,
    cookMinutes: null,
    notes: null,
    tags: ['last'],
    ingredients: [{ quantity: 1, quantityMax: null, unit: 'cup', name: 'broth', note: null }],
    steps: ['Heat it.'],
  }
}

function catalogRecipe(): RecipeView {
  return {
    id: randomUUID(),
    kind: 'catalog',
    title: 'Borrowed Pancakes',
    description: null,
    cuisine: null,
    servings: 4,
    prepMinutes: null,
    cookMinutes: null,
    tags: [],
    notes: null,
    source: { site: 'Forkful Team', url: 'forkful-team:profile-test' },
    ingredients: [{ position: 1, quantity: '1', quantityMax: null, unit: 'cup', name: 'flour', note: null, rawText: '1 cup flour' }],
    steps: ['Mix.'],
    modified: false,
    copyOf: null,
    photo: { url: `${HOST}/catalog/pancakes.webp`, thumbUrl: `${HOST}/catalog/pancakes-thumb.webp` },
  }
}

;(TEST_URL ? describe : describe.skip)('Profile and account deletion (needs DATABASE_URL_TEST)', () => {
  let log: jest.SpyInstance

  beforeAll(async () => {
    log = jest.spyOn(console, 'log').mockImplementation(() => {}) // the printed emails
    await appDb()`delete from app.users where left(username, ${PREFIX.length}) = ${PREFIX}`
  })

  afterAll(async () => {
    await appDb()`delete from app.users where left(username, ${PREFIX.length}) = ${PREFIX}`
    log.mockRestore()
  })

  test('the profile shows the username and email (REQ-7.1)', async () => {
    const u = await makeUser('show')
    await expect(getProfile(u.userId)).resolves.toMatchObject({ username: u.username, email: u.email, role: 'home_cook', pendingEmail: null })
    await expect(getProfile(randomUUID())).resolves.toBeNull()
  })

  describe('changing the username (REQ-7.2)', () => {
    test('needs the right current password, and nothing changes otherwise (A1)', async () => {
      const u = await makeUser('name')
      await expect(changeUsername(u.userId, `${PREFIX}renamed`, '')).resolves.toMatchObject({ ok: false, errors: { current: expect.any(String) } })
      await expect(changeUsername(u.userId, `${PREFIX}renamed`, 'wrong password')).resolves.toMatchObject({
        ok: false,
        errors: { current: expect.stringContaining('nothing was changed') },
      })
      expect((await getProfile(u.userId))!.username).toBe(u.username)
    })

    test('refuses invalid names and names already taken, in any case', async () => {
      const u = await makeUser('name2')
      const other = await makeUser('taken')
      await expect(changeUsername(u.userId, 'no spaces allowed', PASSWORD)).resolves.toMatchObject({ errors: { username: expect.any(String) } })
      await expect(changeUsername(u.userId, other.username.toUpperCase(), PASSWORD)).resolves.toMatchObject({
        errors: { username: expect.stringContaining('already taken') },
      })
    })

    test('saves a new name, and allows changing only its case', async () => {
      const u = await makeUser('name3')
      const renamed = `${PREFIX}new_${randomBytes(3).toString('hex')}`
      await expect(changeUsername(u.userId, renamed, PASSWORD)).resolves.toEqual({ ok: true })
      await expect(changeUsername(u.userId, renamed.toUpperCase(), PASSWORD)).resolves.toEqual({ ok: true })
      expect((await getProfile(u.userId))!.username).toBe(renamed.toUpperCase())
    })
  })

  describe('changing the password (REQ-7.2, REQ-7.4)', () => {
    test('needs the current password, a long enough new one, and a matching confirmation', async () => {
      const u = await makeUser('pw')
      await expect(changePassword(u.userId, 'wrong password', 'new password 1', 'new password 1')).resolves.toMatchObject({ errors: { current: expect.any(String) } })
      await expect(changePassword(u.userId, PASSWORD, 'short', 'short')).resolves.toMatchObject({ errors: { password: expect.any(String) } })
      await expect(changePassword(u.userId, PASSWORD, 'new password 1', 'new password 2')).resolves.toMatchObject({ errors: { confirm: expect.any(String) } })
      await expect(checkLogin(u.username, PASSWORD)).resolves.toMatchObject({ ok: true })
    })

    test('the new password works for logging in, and the old one doesn’t', async () => {
      const u = await makeUser('pw2')
      await expect(changePassword(u.userId, PASSWORD, 'new password 1', 'new password 1')).resolves.toEqual({ ok: true })
      await expect(checkLogin(u.username, 'new password 1')).resolves.toMatchObject({ ok: true })
      await expect(checkLogin(u.username, PASSWORD)).resolves.toMatchObject({ ok: false, reason: 'invalid' })
    })
  })

  describe('changing the email (REQ-7.3, REQ-7.4, REQ-7.7)', () => {
    test('needs the current password, a valid new address, and one nobody else has', async () => {
      const u = await makeUser('mail')
      const other = await makeUser('mailtaken')
      await expect(requestEmailChange(u.userId, freshEmail('x'), 'wrong password')).resolves.toMatchObject({ errors: { current: expect.any(String) } })
      await expect(requestEmailChange(u.userId, 'not-an-email', PASSWORD)).resolves.toMatchObject({ errors: { email: expect.any(String) } })
      await expect(requestEmailChange(u.userId, u.email.toUpperCase(), PASSWORD)).resolves.toMatchObject({
        errors: { email: expect.stringContaining('already your email') },
      })
      await expect(requestEmailChange(u.userId, other.email, PASSWORD)).resolves.toMatchObject({
        errors: { email: expect.stringContaining('already exists') },
      })
      expect((await getProfile(u.userId))!.pendingEmail).toBeNull()
    })

    test('the old email stays until the link is used; then the new one replaces it (REQ-7.3)', async () => {
      const u = await makeUser('mail2')
      const next = freshEmail('next')
      await expect(requestEmailChange(u.userId, next, PASSWORD)).resolves.toMatchObject({ ok: true, email: next })
      const pending = await getProfile(u.userId)
      expect(pending).toMatchObject({ email: u.email, pendingEmail: { email: next } })

      const token = await startEmailChange(u.userId, next) // a link we can see (the emailed one is replaced)
      await expect(confirmEmailChange(token)).resolves.toEqual({ ok: true, email: next })
      await expect(getProfile(u.userId)).resolves.toMatchObject({ email: next, pendingEmail: null })
      await expect(checkLogin(next, PASSWORD)).resolves.toMatchObject({ ok: true })
      await expect(confirmEmailChange(token)).resolves.toMatchObject({ ok: false }) // single use
    })

    test('a newer request replaces the older link', async () => {
      const u = await makeUser('mail3')
      const first = await startEmailChange(u.userId, freshEmail('first'))
      const second = freshEmail('second')
      const latest = await startEmailChange(u.userId, second)
      await expect(confirmEmailChange(first)).resolves.toMatchObject({ ok: false })
      await expect(confirmEmailChange(latest)).resolves.toEqual({ ok: true, email: second })
    })

    test('a link not used within 24 hours is dropped (REQ-7.7, A3)', async () => {
      const u = await makeUser('mail4')
      const token = await startEmailChange(u.userId, freshEmail('late'))
      await appDb()`update app.auth_token set expires_at = now() - interval '1 minute'
                    where user_id = ${u.userId} and purpose = 'email_change'`
      expect((await getProfile(u.userId))!.pendingEmail).toBeNull()
      await expect(confirmEmailChange(token)).resolves.toMatchObject({ ok: false })
      expect((await getProfile(u.userId))!.email).toBe(u.email)
    })

    test('a cancelled change can’t be confirmed', async () => {
      const u = await makeUser('mail5')
      const token = await startEmailChange(u.userId, freshEmail('cancel'))
      await cancelEmailChange(u.userId)
      expect((await getProfile(u.userId))!.pendingEmail).toBeNull()
      await expect(confirmEmailChange(token)).resolves.toMatchObject({ ok: false })
    })

    test('if someone else takes the address first, nothing changes and the link stays unused', async () => {
      const u = await makeUser('mail6')
      const wanted = freshEmail('race')
      const token = await startEmailChange(u.userId, wanted)
      const other = await makeUser('racer')
      await appDb()`update app.users set email = ${wanted} where user_id = ${other.userId}`
      await expect(confirmEmailChange(token)).resolves.toMatchObject({ ok: false, error: expect.stringContaining('another account') })
      expect((await getProfile(u.userId))!.email).toBe(u.email)
    })

    test('a made-up link does nothing', async () => {
      await expect(confirmEmailChange('not-a-real-token')).resolves.toMatchObject({ ok: false })
      await expect(confirmEmailChange('')).resolves.toMatchObject({ ok: false })
    })
  })

  describe('deleting the account (REQ-7.5, REQ-7.6, UC-7 A2)', () => {
    test('needs the box ticked and the right password; nothing is deleted otherwise', async () => {
      const u = await makeUser('del')
      await expect(deleteAccount(u.userId, PASSWORD, false)).resolves.toMatchObject({ ok: false, errors: { form: expect.any(String) } })
      await expect(deleteAccount(u.userId, 'wrong password', true)).resolves.toMatchObject({ ok: false, errors: { current: expect.any(String) } })
      await expect(getProfile(u.userId)).resolves.not.toBeNull()
    })

    test('an admin can’t delete their own account here', async () => {
      const admin = await makeUser('admin', 'admin')
      await expect(deleteAccount(admin.userId, PASSWORD, true)).resolves.toMatchObject({ ok: false, errors: { form: expect.stringContaining('Admin') } })
      await expect(getProfile(admin.userId)).resolves.not.toBeNull()
    })

    test('deletes the account and everything it owns at once, listing only its own photos', async () => {
      const u = await makeUser('del2')
      const own = { url: `${HOST}/recipes/${u.userId}/a.webp`, thumbUrl: `${HOST}/recipes/${u.userId}/a-thumb.webp` }
      await createPrivateRecipe(u.userId, recipe(), own)
      await saveCopy(u.userId, catalogRecipe()) // shows the catalog's photo, which must not be listed
      await startEmailChange(u.userId, freshEmail('gone'))

      const result = await deleteAccount(u.userId, PASSWORD, true)
      expect(result).toEqual({ ok: true, photoUrls: [own.url, own.thumbUrl] })

      await expect(getProfile(u.userId)).resolves.toBeNull()
      await expect(checkLogin(u.username, PASSWORD)).resolves.toMatchObject({ ok: false })
      // Nothing of theirs is left in the live database (REQ-7.6). Recipes are counted
      // as that user, since row-level security only shows a user their own.
      const [left] = await appDb()`
        select (select count(*) from app.auth_token where user_id = ${u.userId})::int as tokens,
               (select count(*) from app.session where user_id = ${u.userId})::int as sessions`
      expect(left).toEqual({ tokens: 0, sessions: 0 })
      const [recipes] = await asUser(u.userId, (sql) => [sql`select count(*)::int as n from app.recipe where owner_id = ${u.userId}`])
      expect(recipes[0].n).toBe(0)
    })

    test('deleting an account that’s already gone does nothing', async () => {
      await expect(deleteAccountData(randomUUID())).resolves.toEqual({ deleted: false, photoUrls: [] })
    })
  })
})
