// Cooking mode (UC-13 · REQ-13.1–13.6; decision 33). Pure and browser-safe:
// the step-by-step state, the messages shown when it ends, and asking the browser
// to keep the screen on. The view is src/components/CookingMode.tsx.

/** REQ-13.4: cooking mode ends after an hour, so the screen can sleep again. */
export const COOKING_LIMIT_MS = 60 * 60 * 1000

/** Why cooking mode ended (REQ-13.4, UC-13 step 5, A2, A3). */
export type ExitReason = 'finished' | 'exited' | 'hidden' | 'timeout'

export type CookingState = {
  active: boolean
  step: number // 0-based, kept after an unplanned exit so the user can carry on
  count: number
  lastExit: ExitReason | null
}

export type CookingAction =
  | { type: 'start'; count: number }
  | { type: 'resume'; count: number } // back to the step where it stopped
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'exit'; reason: ExitReason }

export const notCooking: CookingState = { active: false, step: 0, count: 0, lastExit: null }

export function cookingReducer(state: CookingState, action: CookingAction): CookingState {
  switch (action.type) {
    case 'start':
      return action.count > 0 ? { active: true, step: 0, count: action.count, lastExit: null } : state
    case 'resume': {
      if (action.count <= 0) return state
      return { active: true, step: Math.min(state.step, action.count - 1), count: action.count, lastExit: null }
    }
    case 'next':
      if (!state.active) return state
      // UC-13 step 4–5: finishing the last step ends cooking mode.
      if (state.step >= state.count - 1) return { ...state, active: false, step: 0, lastExit: 'finished' }
      return { ...state, step: state.step + 1 }
    case 'previous':
      return state.active ? { ...state, step: Math.max(0, state.step - 1) } : state
    case 'exit':
      if (!state.active) return state
      // Leaving on purpose starts over next time; a tab switch or the time limit keeps the place.
      return { ...state, active: false, step: action.reason === 'exited' ? 0 : state.step, lastExit: action.reason }
  }
}

export function stepLabel(step: number, count: number): string {
  return `Step ${step + 1} of ${count}`
}

/** What the recipe page says after cooking mode ends; null when nothing needs saying. */
export function exitMessage(state: CookingState): string | null {
  const where = `You were on step ${state.step + 1} of ${state.count}.`
  switch (state.lastExit) {
    case 'finished':
      return 'You finished the last step, so cooking mode has ended and your screen can sleep again.'
    case 'hidden':
      return `Cooking mode ended because you switched to another tab or app, so your screen can sleep again. ${where}`
    case 'timeout':
      return `Cooking mode ended after an hour, so your screen can sleep again. ${where}`
    default:
      return null
  }
}

/** Whether the page can offer to carry on from the step where cooking mode stopped. */
export function canResume(state: CookingState): boolean {
  return !state.active && (state.lastExit === 'hidden' || state.lastExit === 'timeout')
}

// --- Keeping the screen on (REQ-13.3, REQ-13.5) ----------------------------------------------

type Sentinel = { released?: boolean; release(): Promise<void>; addEventListener(type: 'release', fn: () => void): void }
export type WakeLockNavigator = { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } }

export type ScreenLock =
  | { ok: true; release(): Promise<void>; onLost(fn: () => void): void }
  | { ok: false; why: 'unsupported' | 'refused' }

/**
 * Ask the browser to keep the screen on (the Screen Wake Lock API). Never throws:
 * an older browser, or one that says no (battery saver, an iframe, a hidden tab),
 * gives a reason the page can show (REQ-13.5).
 */
export async function keepScreenOn(nav: WakeLockNavigator | undefined): Promise<ScreenLock> {
  if (!nav?.wakeLock || typeof nav.wakeLock.request !== 'function') return { ok: false, why: 'unsupported' }
  let sentinel: Sentinel
  try {
    sentinel = await nav.wakeLock.request('screen')
  } catch {
    return { ok: false, why: 'refused' }
  }
  let releasing = false
  return {
    ok: true,
    async release() {
      releasing = true
      if (!sentinel.released) await sentinel.release().catch(() => {})
    },
    onLost(fn) {
      // The browser can drop the lock on its own (battery saver, for one); tell the page.
      sentinel.addEventListener('release', () => {
        if (!releasing) fn()
      })
    },
  }
}

/** REQ-13.5: what to tell the user when the screen may sleep. */
export function screenLockMessage(why: 'unsupported' | 'refused' | 'lost'): string {
  const advice = 'Tap the screen now and then, or change your device’s screen timeout while you cook.'
  if (why === 'unsupported') return `This browser can’t keep the screen on, so it may dim or sleep. ${advice}`
  return `The browser didn’t let Forkful keep the screen on (battery saver can do this), so it may dim or sleep. ${advice}`
}
