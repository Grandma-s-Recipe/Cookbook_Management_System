/** @jest-environment node */
// Cooking mode (UC-13 · REQ-13.2–13.5): moving through the steps, how it ends,
// and keeping the screen on, with the browser's Wake Lock API faked.

import {
  canResume,
  COOKING_LIMIT_MS,
  cookingReducer,
  exitMessage,
  keepScreenOn,
  notCooking,
  screenLockMessage,
  stepLabel,
  type CookingAction,
  type CookingState,
  type WakeLockNavigator,
} from '../src/lib/cooking'

function run(actions: CookingAction[], from: CookingState = notCooking): CookingState {
  return actions.reduce(cookingReducer, from)
}

describe('steps (REQ-13.2)', () => {
  test('starts on the first step', () => {
    expect(run([{ type: 'start', count: 3 }])).toEqual({ active: true, step: 0, count: 3, lastExit: null })
  })

  test('a recipe with no steps doesn’t start', () => {
    expect(run([{ type: 'start', count: 0 }])).toEqual(notCooking)
  })

  test('Next and Previous move one step, and Previous stops at the first', () => {
    const s = run([{ type: 'start', count: 3 }, { type: 'next' }, { type: 'next' }, { type: 'previous' }])
    expect(s.step).toBe(1)
    expect(run([{ type: 'start', count: 3 }, { type: 'previous' }]).step).toBe(0)
  })

  test('Next on the last step finishes and ends cooking mode (REQ-13.4, UC-13 step 5)', () => {
    const s = run([{ type: 'start', count: 2 }, { type: 'next' }, { type: 'next' }])
    expect(s).toMatchObject({ active: false, lastExit: 'finished' })
    expect(exitMessage(s)).toMatch(/finished the last step/)
    expect(canResume(s)).toBe(false)
  })

  test('a one-step recipe finishes on its first Next', () => {
    expect(run([{ type: 'start', count: 1 }, { type: 'next' }])).toMatchObject({ active: false, lastExit: 'finished' })
  })

  test('step labels count from one', () => {
    expect(stepLabel(0, 5)).toBe('Step 1 of 5')
    expect(stepLabel(4, 5)).toBe('Step 5 of 5')
  })

  test('nothing moves while cooking mode is off', () => {
    expect(run([{ type: 'next' }, { type: 'previous' }, { type: 'exit', reason: 'hidden' }])).toEqual(notCooking)
  })
})

describe('ending (REQ-13.4, A2, A3)', () => {
  const onStep3 = run([{ type: 'start', count: 5 }, { type: 'next' }, { type: 'next' }])

  test('exiting on purpose ends quietly and starts over next time (A3)', () => {
    const s = cookingReducer(onStep3, { type: 'exit', reason: 'exited' })
    expect(s).toMatchObject({ active: false, step: 0, lastExit: 'exited' })
    expect(exitMessage(s)).toBeNull()
    expect(canResume(s)).toBe(false)
  })

  test('a tab switch ends it, says why, and keeps the place (A2)', () => {
    const s = cookingReducer(onStep3, { type: 'exit', reason: 'hidden' })
    expect(s).toMatchObject({ active: false, step: 2, lastExit: 'hidden' })
    expect(exitMessage(s)).toMatch(/switched to another tab.*step 3 of 5/)
    expect(canResume(s)).toBe(true)
    expect(cookingReducer(s, { type: 'resume', count: 5 })).toEqual({ active: true, step: 2, count: 5, lastExit: null })
  })

  test('the hour limit ends it the same way (A2)', () => {
    expect(COOKING_LIMIT_MS).toBe(60 * 60 * 1000)
    const s = cookingReducer(onStep3, { type: 'exit', reason: 'timeout' })
    expect(exitMessage(s)).toMatch(/after an hour.*step 3 of 5/)
    expect(canResume(s)).toBe(true)
  })

  test('carrying on after the recipe lost steps lands on the last one', () => {
    const s = cookingReducer(onStep3, { type: 'exit', reason: 'hidden' })
    expect(cookingReducer(s, { type: 'resume', count: 2 }).step).toBe(1)
  })
})

describe('keeping the screen on (REQ-13.3, REQ-13.5)', () => {
  function fakeNavigator(behaviour: 'grant' | 'refuse') {
    const calls: string[] = []
    let onRelease: (() => void) | null = null
    const sentinel = {
      released: false,
      async release() {
        calls.push('release')
        sentinel.released = true
        onRelease?.()
      },
      addEventListener(_type: 'release', fn: () => void) {
        onRelease = fn
      },
    }
    const nav: WakeLockNavigator = {
      wakeLock: {
        async request(type) {
          calls.push(`request ${type}`)
          if (behaviour === 'refuse') throw new Error('NotAllowedError')
          return sentinel
        },
      },
    }
    return { nav, calls, sentinel, browserDrops: () => { sentinel.released = true; onRelease?.() } }
  }

  test('asks for a screen lock and releases it once', async () => {
    const { nav, calls } = fakeNavigator('grant')
    const lock = await keepScreenOn(nav)
    expect(lock.ok).toBe(true)
    if (!lock.ok) return
    await lock.release()
    await lock.release()
    expect(calls).toEqual(['request screen', 'release'])
  })

  test('a browser without the Wake Lock API says the screen may sleep (REQ-13.5)', async () => {
    expect(await keepScreenOn({})).toEqual({ ok: false, why: 'unsupported' })
    expect(await keepScreenOn(undefined)).toEqual({ ok: false, why: 'unsupported' })
    expect(screenLockMessage('unsupported')).toMatch(/can’t keep the screen on.*may dim or sleep/)
  })

  test('a refused request doesn’t throw (REQ-13.5)', async () => {
    const { nav } = fakeNavigator('refuse')
    expect(await keepScreenOn(nav)).toEqual({ ok: false, why: 'refused' })
    expect(screenLockMessage('refused')).toMatch(/may dim or sleep/)
  })

  test('the page hears when the browser drops the lock, but not when we release it', async () => {
    const dropped = fakeNavigator('grant')
    const lock = await keepScreenOn(dropped.nav)
    let lost = 0
    if (lock.ok) lock.onLost(() => lost++)
    dropped.browserDrops()
    expect(lost).toBe(1)

    const ours = fakeNavigator('grant')
    const lock2 = await keepScreenOn(ours.nav)
    let lost2 = 0
    if (lock2.ok) {
      lock2.onLost(() => lost2++)
      await lock2.release()
    }
    expect(lost2).toBe(0)
  })
})
