// Account logic: sign up, email verification, login checks, password reset, cleanup,
// and the profile: changing username, email, and password, and deleting the account.
// (SRS §4.7 User Profiles, §4.8 Account Creation, §4.9 Login and Authentication)
//
// No Next.js APIs in here (no cookies, no redirects); the server actions in
// src/app/(auth)/actions.ts call these functions and handle the web side.

import { appDb, asUser } from '@/lib/db'
import { linkEmail, sendEmail } from '@/lib/email'
import { burnPasswordCheck, hashPassword, verifyPassword } from '@/lib/auth/password'
import { generateToken, hashToken } from '@/lib/auth/tokens'
import { normalizeEmail, validateEmail, validatePassword, validateUsername } from '@/lib/auth/validation'
import { ownPhotoUrls, photoFromColumns } from '@/lib/photos/rules'
import type { UnitSystem } from '@/lib/units'

const VERIFY_HOURS = 24 // REQ-8.6
const RESET_HOURS = 1 // REQ-9.5
const UNVERIFIED_DAYS = 7 // REQ-8.8
const EMAIL_CHANGE_HOURS = 24 // REQ-7.7

export type FieldErrors = Partial<Record<'username' | 'email' | 'password' | 'confirm' | 'age', string>>

/** The site's public address, used in email links. */
export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '')
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  return 'http://localhost:3000'
}

// ---------------------------------------------------------------------------
// Sign up (REQ-8.1 to 8.5)
// ---------------------------------------------------------------------------

export async function registerAccount(input: {
  username: string
  email: string
  password: string
  confirm: string
  ageConfirmed: boolean
}): Promise<{ ok: true; email: string; emailSent: boolean } | { ok: false; errors: FieldErrors }> {
  const username = input.username.trim()
  const email = input.email.trim()

  const errors: FieldErrors = {}
  const u = validateUsername(username)
  if (u) errors.username = u
  const e = validateEmail(email)
  if (e) errors.email = e
  const p = validatePassword(input.password)
  if (p) errors.password = p
  else if (input.password !== input.confirm) {
    errors.confirm = 'The passwords don’t match. Both password fields must be the same. Type them again.'
  }
  if (!input.ageConfirmed) {
    errors.age = 'You need to confirm you are 13 or older. Forkful is only for users 13 and up (COPPA). Tick the box to continue.'
  }
  if (Object.keys(errors).length) return { ok: false, errors }

  // REQ-8.2: say which one is taken.
  const taken = await appDb()`
    select lower(username) = lower(${username}) as username_taken,
           lower(email) = ${normalizeEmail(email)} as email_taken
    from app.users
    where lower(username) = lower(${username}) or lower(email) = ${normalizeEmail(email)}`
  if (taken.some((r) => r.username_taken)) {
    errors.username = 'That username is already taken. Each username can belong to only one account. Choose a different one.'
  }
  if (taken.some((r) => r.email_taken)) {
    errors.email = 'An account with that email already exists. Each email can have only one account (BR-5). Log in, or reset your password.'
  }
  if (Object.keys(errors).length) return { ok: false, errors }

  const passwordHash = await hashPassword(input.password)

  let userId: string
  try {
    const [row] = await appDb()`
      insert into app.users (username, email, password_hash, age_confirmed_at)
      values (${username}, ${email}, ${passwordHash}, now())
      returning user_id`
    userId = row.user_id
  } catch (err) {
    // Someone else signed up with the same name in the same instant.
    if (isUniqueViolation(err)) {
      return { ok: false, errors: { username: 'That username or email was just taken. Try a different one.' } }
    }
    throw err
  }

  const emailSent = await sendTokenEmail(userId, email, 'verify')
  return { ok: true, email, emailSent }
}

// ---------------------------------------------------------------------------
// Email links (verify: REQ-8.4, 8.6 / reset: REQ-9.5)
// ---------------------------------------------------------------------------

/** Creates a fresh single-use link, cancels older ones of the same kind, and emails it. */
async function sendTokenEmail(userId: string, email: string, purpose: 'verify' | 'reset'): Promise<boolean> {
  const token = generateToken()
  const hours = purpose === 'verify' ? VERIFY_HOURS : RESET_HOURS

  await appDb().transaction([
    appDb()`update app.auth_token set used_at = now()
            where user_id = ${userId} and purpose = ${purpose} and used_at is null`,
    appDb()`insert into app.auth_token (user_id, purpose, token_hash, expires_at)
            values (${userId}, ${purpose}, ${hashToken(token)}, now() + make_interval(hours => ${hours}))`,
  ])

  const message =
    purpose === 'verify'
      ? linkEmail({
          to: email,
          subject: 'Verify your Forkful email',
          intro: 'Welcome to Forkful! Confirm your email address to finish creating your account.',
          buttonText: 'Verify my email',
          url: `${appUrl()}/verify?token=${token}`,
          outro: `This link works once and expires in ${VERIFY_HOURS} hours. If you didn’t sign up, you can ignore this email.`,
        })
      : linkEmail({
          to: email,
          subject: 'Reset your Forkful password',
          intro: 'Someone asked to reset the password for your Forkful account.',
          buttonText: 'Choose a new password',
          url: `${appUrl()}/reset-password?token=${token}`,
          outro: `This link works once and expires in ${RESET_HOURS} hour. If you didn’t ask for this, ignore this email and your password stays the same.`,
        })

  try {
    await sendEmail(message)
    return true
  } catch (err) {
    console.error(`Could not send ${purpose} email:`, err instanceof Error ? err.message : err)
    return false
  }
}

/** REQ-8.4, REQ-8.6: uses the link once, if it hasn't expired, and marks the account verified. */
export async function verifyEmailToken(token: string): Promise<boolean> {
  if (!token) return false
  const rows = await appDb()`
    with t as (
      update app.auth_token set used_at = now()
      where token_hash = ${hashToken(token)} and purpose = 'verify'
        and used_at is null and expires_at > now()
      returning user_id
    )
    update app.users u set is_verified = true
    from t where u.user_id = t.user_id
    returning u.user_id`
  return rows.length > 0
}

/**
 * REQ-8.6: send a new verification link. Always "succeeds" from the caller's point of
 * view, so the response doesn't reveal which emails have accounts.
 */
export async function resendVerification(email: string): Promise<void> {
  const [user] = await appDb()`
    select user_id, email from app.users
    where lower(email) = ${normalizeEmail(email)} and not is_verified`
  if (user) await sendTokenEmail(user.user_id, user.email, 'verify')
}

// ---------------------------------------------------------------------------
// Login (REQ-9.1, 9.2, 8.7, 6.2)
// ---------------------------------------------------------------------------

export type LoginResult =
  | { ok: true; userId: string }
  | { ok: false; reason: 'invalid' | 'unverified' | 'disabled'; email?: string }

export async function checkLogin(identifier: string, password: string): Promise<LoginResult> {
  const id = identifier.trim()
  const [user] = id
    ? await appDb()`
        select user_id, email, password_hash, is_verified, is_disabled from app.users
        where lower(username) = lower(${id}) or lower(email) = lower(${id})
        limit 1`
    : []

  if (!user) {
    await burnPasswordCheck(password)
    return { ok: false, reason: 'invalid' }
  }
  if (!(await verifyPassword(user.password_hash, password))) return { ok: false, reason: 'invalid' }

  // Only after the right password do we say anything more specific.
  if (!user.is_verified) return { ok: false, reason: 'unverified', email: user.email }
  if (user.is_disabled) return { ok: false, reason: 'disabled' }
  return { ok: true, userId: user.user_id }
}

// ---------------------------------------------------------------------------
// Password reset (REQ-9.5)
// ---------------------------------------------------------------------------

/** Always "succeeds", so the response doesn't reveal which emails have accounts. */
export async function requestPasswordReset(email: string): Promise<void> {
  if (validateEmail(email)) return
  const [user] = await appDb()`
    select user_id, email from app.users where lower(email) = ${normalizeEmail(email)}`
  if (user) await sendTokenEmail(user.user_id, user.email, 'reset')
}

/**
 * Uses the reset link once, sets the new password, and ends every session for
 * that account, all in one statement so it can't half-happen.
 */
export async function resetPassword(
  token: string,
  password: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const problem = validatePassword(password)
  if (problem) return { ok: false, error: problem }

  const newHash = await hashPassword(password)
  const rows = await appDb()`
    with t as (
      update app.auth_token set used_at = now()
      where token_hash = ${hashToken(token)} and purpose = 'reset'
        and used_at is null and expires_at > now()
      returning user_id
    ),
    u as (
      update app.users set password_hash = ${newHash}
      where user_id in (select user_id from t)
      returning user_id
    ),
    s as (
      delete from app.session where user_id in (select user_id from u)
    )
    select user_id from u`

  if (!rows.length) {
    return {
      ok: false,
      error: 'This reset link doesn’t work. It may have expired (links last 1 hour) or already been used. Request a new link.',
    }
  }
  return { ok: true }
}

// ---------------------------------------------------------------------------
// Daily cleanup (REQ-8.8), called by the cron route
// ---------------------------------------------------------------------------

export async function cleanupExpired(): Promise<{ users: number; sessions: number; tokens: number }> {
  const [users, sessions, tokens] = await appDb().transaction([
    appDb()`delete from app.users
            where not is_verified and created_at < now() - make_interval(days => ${UNVERIFIED_DAYS})
            returning 1`,
    appDb()`delete from app.session
            where expires_at < now() or last_seen_at < now() - interval '30 minutes'
            returning 1`,
    appDb()`delete from app.auth_token
            where (used_at is not null or expires_at < now()) and created_at < now() - interval '1 day'
            returning 1`,
  ])
  return { users: users.length, sessions: sessions.length, tokens: tokens.length }
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505'
}

// --- Profile preference (REQ-7.8) -------------------------------------------------

/** Save which units the recipe pages start in: 'original', 'us', or 'metric'. */
export async function setUnitPreference(userId: string, system: UnitSystem): Promise<void> {
  await appDb()`update app.users set unit_preference = ${system} where user_id = ${userId}`
}

// ---------------------------------------------------------------------------
// Profile (REQ-7.1 to 7.7; decision 29)
// ---------------------------------------------------------------------------

export type Profile = {
  username: string
  email: string
  role: 'home_cook' | 'admin'
  createdAt: string
  pendingEmail: { email: string; expiresAt: string; hoursLeft: number } | null // REQ-7.3: waiting for its link to be used
}

/** REQ-7.1: what the Profile page shows. */
export async function getProfile(userId: string): Promise<Profile | null> {
  const [row] = await appDb()`
    select u.username, u.email, u.role, u.created_at, t.new_email, t.expires_at, 
      greatest(1, ceil(extract(epoch from t.expires_at - now()) / 3600))::int as hours_left
    from app.users u
    left join lateral (
      select new_email, expires_at from app.auth_token
      where user_id = u.user_id and purpose = 'email_change' and used_at is null and expires_at > now()
      order by created_at desc
      limit 1
    ) t on true
    where u.user_id = ${userId}`
  if (!row) return null
  return {
    username: row.username,
    email: row.email,
    role: row.role,
    createdAt: new Date(row.created_at).toISOString(),
    pendingEmail: row.new_email
      ? { email: row.new_email, expiresAt: new Date(row.expires_at).toISOString(), hoursLeft: row.hours_left }
      : null,
  }
}

/** Which field each profile error belongs to; `current` is the current-password box. */
export type ProfileErrors = Partial<Record<'username' | 'email' | 'password' | 'confirm' | 'current' | 'form', string>>
export type ProfileResult = { ok: true } | { ok: false; errors: ProfileErrors }

const NEED_CURRENT = 'Enter your current password. It’s needed to confirm changes to your account. Type it in, then save.'
const WRONG_CURRENT = 'That isn’t your current password, so nothing was changed. Type your current password again.'
const NO_ACCOUNT = 'Your account couldn’t be found. It may have just been deleted. Log in again.'

/** UC-7 step 3, A1: every profile change needs the current password. */
async function checkCurrentPassword(userId: string, password: string): Promise<boolean> {
  const [user] = await appDb()`select password_hash from app.users where user_id = ${userId}`
  if (!user) {
    await burnPasswordCheck(password)
    return false
  }
  return verifyPassword(user.password_hash, password)
}

/** REQ-7.2: change the username, after the current password (UC-7). */
export async function changeUsername(userId: string, username: string, currentPassword: string): Promise<ProfileResult> {
  const name = username.trim()
  const invalid = validateUsername(name)
  if (invalid) return { ok: false, errors: { username: invalid } }
  if (!currentPassword) return { ok: false, errors: { current: NEED_CURRENT } }
  if (!(await checkCurrentPassword(userId, currentPassword))) return { ok: false, errors: { current: WRONG_CURRENT } }
  try {
    const rows = await appDb()`update app.users set username = ${name} where user_id = ${userId} returning 1`
    if (!rows.length) return { ok: false, errors: { form: NO_ACCOUNT } }
  } catch (err) {
    if (isUniqueViolation(err)) {
      return { ok: false, errors: { username: 'That username is already taken. Each username can belong to only one account. Choose a different one.' } }
    }
    throw err
  }
  return { ok: true }
}

/**
 * REQ-7.2, REQ-7.4: change the password, after the current one. The caller then
 * ends the account's other sessions (endOtherSessions in session.ts).
 */
export async function changePassword(
  userId: string,
  currentPassword: string,
  password: string,
  confirm: string,
): Promise<ProfileResult> {
  const invalid = validatePassword(password)
  if (invalid) return { ok: false, errors: { password: invalid } }
  if (password !== confirm) {
    return { ok: false, errors: { confirm: 'The new passwords don’t match. Both new password fields must be the same. Type them again.' } }
  }
  if (!currentPassword) return { ok: false, errors: { current: NEED_CURRENT } }
  if (!(await checkCurrentPassword(userId, currentPassword))) return { ok: false, errors: { current: WRONG_CURRENT } }
  const rows = await appDb()`update app.users set password_hash = ${await hashPassword(password)} where user_id = ${userId} returning 1`
  return rows.length ? { ok: true } : { ok: false, errors: { form: NO_ACCOUNT } }
}

/**
 * Start an email change without any checks, and return the raw token for the link.
 * Cancels any earlier pending change. Use requestEmailChange(); exported for tests.
 */
export async function startEmailChange(userId: string, newEmail: string): Promise<string> {
  const token = generateToken()
  await appDb().transaction([
    appDb()`update app.auth_token set used_at = now()
            where user_id = ${userId} and purpose = 'email_change' and used_at is null`,
    appDb()`insert into app.auth_token (user_id, purpose, token_hash, new_email, expires_at)
            values (${userId}, 'email_change', ${hashToken(token)}, ${newEmail},
                    now() + make_interval(hours => ${EMAIL_CHANGE_HOURS}))`,
  ])
  return token
}

/**
 * REQ-7.3, REQ-7.4: after the current password, email a single-use link to the new
 * address. The old address stays until the link is used, and is told about the
 * change. Unused links stop working after 24 hours (REQ-7.7).
 */
export async function requestEmailChange(
  userId: string,
  newEmail: string,
  currentPassword: string,
): Promise<{ ok: true; email: string; emailSent: boolean } | { ok: false; errors: ProfileErrors }> {
  const email = newEmail.trim()
  const invalid = validateEmail(email)
  if (invalid) return { ok: false, errors: { email: invalid } }
  if (!currentPassword) return { ok: false, errors: { current: NEED_CURRENT } }

  const [user] = await appDb()`select email, password_hash from app.users where user_id = ${userId}`
  if (!user) {
    await burnPasswordCheck(currentPassword)
    return { ok: false, errors: { form: NO_ACCOUNT } }
  }
  if (!(await verifyPassword(user.password_hash, currentPassword))) return { ok: false, errors: { current: WRONG_CURRENT } }
  if (normalizeEmail(user.email) === normalizeEmail(email)) {
    return { ok: false, errors: { email: 'That’s already your email address. Nothing needs changing. Enter a different one.' } }
  }
  const taken = await appDb()`
    select 1 from app.users where lower(email) = ${normalizeEmail(email)} and user_id <> ${userId}`
  if (taken.length) {
    return { ok: false, errors: { email: 'An account with that email already exists. Each email can have only one account (BR-5). Use a different one.' } }
  }

  const token = await startEmailChange(userId, email)
  let emailSent = true
  try {
    await sendEmail(
      linkEmail({
        to: email,
        subject: 'Confirm your new Forkful email',
        intro: 'You asked to change the email address on your Forkful account to this one.',
        buttonText: 'Confirm my new email',
        url: `${appUrl()}/confirm-email?token=${token}`,
        outro: `This link works once and expires in ${EMAIL_CHANGE_HOURS} hours. Until then, your account keeps its current email. If you didn’t ask for this, ignore this email.`,
      }),
    )
  } catch (err) {
    console.error('Could not send email-change email:', err instanceof Error ? err.message : err)
    emailSent = false
  }
  // Tell the current address too, so a stolen password can't quietly move the account.
  try {
    await sendEmail(
      linkEmail({
        to: user.email,
        subject: 'Your Forkful email is being changed',
        intro: `Someone asked to change your Forkful account’s email to ${email}. It changes only once the link sent there is used.`,
        buttonText: 'Open my profile',
        url: `${appUrl()}/profile`,
        outro: 'If this wasn’t you, log in, cancel the change on your profile, and change your password.',
      }),
    )
  } catch (err) {
    console.error('Could not send email-change notice:', err instanceof Error ? err.message : err)
  }
  return { ok: true, email, emailSent }
}

/** REQ-7.3: use the link once, if it hasn't expired (REQ-7.7), and switch to the new email. */
export async function confirmEmailChange(token: string): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  const broken =
    'This link doesn’t work. It may have expired (links last 24 hours), been used already, or been replaced by a newer one. Request the change again from your profile.'
  if (!token) return { ok: false, error: broken }
  try {
    const rows = await appDb()`
      with t as (
        update app.auth_token set used_at = now()
        where token_hash = ${hashToken(token)} and purpose = 'email_change'
          and used_at is null and expires_at > now()
        returning user_id, new_email
      )
      update app.users u set email = t.new_email
      from t where u.user_id = t.user_id
      returning u.email`
    return rows.length ? { ok: true, email: rows[0].email } : { ok: false, error: broken }
  } catch (err) {
    if (isUniqueViolation(err)) {
      // Someone else took the address since the link was sent; the link stays unused.
      return { ok: false, error: 'That email now belongs to another account, so your email wasn’t changed. Request a change to a different address.' }
    }
    throw err
  }
}

/** Cancel a pending email change (UC-7): its link stops working. */
export async function cancelEmailChange(userId: string): Promise<void> {
  await appDb()`update app.auth_token set used_at = now()
                where user_id = ${userId} and purpose = 'email_change' and used_at is null`
}

/**
 * Permanently delete an account and everything it owns: recipes, ingredients,
 * steps, tags, sessions, and links (database cascades; REQ-7.5, REQ-7.6). Returns
 * the account's own photo files for the caller to delete from storage; catalog
 * photos shown on its saved copies are never listed. Also for the admin (REQ-6.3).
 */
export async function deleteAccountData(userId: string): Promise<{ deleted: boolean; photoUrls: string[] }> {
  const [photos] = await asUser(userId, (sql) => [
    sql`select photo_path, thumb_path from app.recipe where owner_id = ${userId}`,
  ])
  const rows = await appDb()`delete from app.users where user_id = ${userId} returning 1`
  return {
    deleted: rows.length > 0,
    photoUrls: photos.flatMap((r) => ownPhotoUrls(photoFromColumns(r.photo_path, r.thumb_path), userId)),
  }
}

/**
 * REQ-7.5, UC-7 A2: delete your own account after confirming with your password.
 * Admin accounts can't be deleted this way, so the site always keeps an admin.
 */
export async function deleteAccount(
  userId: string,
  currentPassword: string,
  confirmed: boolean,
): Promise<{ ok: true; photoUrls: string[] } | { ok: false; errors: ProfileErrors }> {
  if (!confirmed) {
    return { ok: false, errors: { form: 'Your account wasn’t deleted, because the box wasn’t ticked. Tick it to confirm you understand, then delete.' } }
  }
  if (!currentPassword) return { ok: false, errors: { current: NEED_CURRENT } }
  const [user] = await appDb()`select role, password_hash from app.users where user_id = ${userId}`
  if (!user) {
    await burnPasswordCheck(currentPassword)
    return { ok: false, errors: { form: NO_ACCOUNT } }
  }
  if (!(await verifyPassword(user.password_hash, currentPassword))) return { ok: false, errors: { current: WRONG_CURRENT } }
  if (user.role === 'admin') {
    return {
      ok: false,
      errors: { form: 'Admin accounts can’t be deleted from the Profile page, so the site always has an admin. Ask the team to change your role first.' },
    }
  }
  const result = await deleteAccountData(userId)
  return result.deleted ? { ok: true, photoUrls: result.photoUrls } : { ok: false, errors: { form: NO_ACCOUNT } }
}
