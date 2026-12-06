'use client'
// Cooking mode's view (UC-13 · REQ-13.2–13.6; decision 33): a full-screen dialog
// with one step at a time in large text, Next and Previous, an ingredient list to
// open, and the same servings control and unit toggle as the recipe page.
// While it's open it keeps the screen on, and it ends on a tab switch or after an hour.
// ScaledRecipe owns the step and the amounts, so the page and this view always agree.

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { COOKING_LIMIT_MS, keepScreenOn, screenLockMessage, stepLabel, type ExitReason, type WakeLockNavigator } from '@/lib/cooking'
import type { ShownIngredient } from '@/lib/units'

type Props = {
  title: string
  ingredients: ShownIngredient[]
  steps: string[]
  step: number
  controls: ReactNode // the servings control and unit toggle (REQ-13.6)
  onNext(): void
  onPrevious(): void
  onExit(reason: ExitReason): void
}

export function CookingMode({ title, ingredients, steps, step, controls, onNext, onPrevious, onExit }: Props) {
  const id = useId()
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const nextRef = useRef<HTMLButtonElement | null>(null)
  const exitRef = useRef(onExit)
  const [lockNotice, setLockNotice] = useState<string | null>(null)

  useEffect(() => {
    exitRef.current = onExit
  })

  // Open as a modal, keep the screen on, and end on a tab switch or after an hour (REQ-13.3, 13.4).
  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) {
      dialog.showModal()
      nextRef.current?.focus() // start on Next rather than Exit
    }

    let stopped = false
    let release: (() => Promise<void>) | null = null
    keepScreenOn(navigator as unknown as WakeLockNavigator).then((lock) => {
      if (!lock.ok) {
        if (!stopped) setLockNotice(screenLockMessage(lock.why)) // REQ-13.5: stay in cooking mode, but say so
        return
      }
      if (stopped) {
        void lock.release()
        return
      }
      release = lock.release
      lock.onLost(() => {
        if (!stopped && document.visibilityState === 'visible') setLockNotice(screenLockMessage('lost'))
      })
    })

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') exitRef.current('hidden')
    }
    document.addEventListener('visibilitychange', onVisibility)
    const timer = setTimeout(() => exitRef.current('timeout'), COOKING_LIMIT_MS)

    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      if (release) void release()
      if (dialog?.open) dialog.close()
    }
  }, [])

  const count = steps.length
  const last = step >= count - 1

  function onKeyDown(e: KeyboardEvent<HTMLDialogElement>) {
    // Arrow keys move between steps, except while typing in the servings box or using the unit choices.
    const target = e.target as HTMLElement
    if (target.closest('input, select, textarea, summary')) return
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      onNext()
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      onPrevious()
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="cooking-mode"
      aria-labelledby={`${id}-title`}
      onCancel={(e) => {
        e.preventDefault() // Escape exits through the same path as the Exit button
        onExit('exited')
      }}
      onKeyDown={onKeyDown}
    >
      <div className="cooking-inner">
        <header className="cooking-top">
          <p id={`${id}-title`} className="cooking-title">
            <span className="visually-hidden">Cooking mode: </span>
            {title}
          </p>
          <button type="button" className="secondary" onClick={() => onExit('exited')}>
            Exit cooking mode
          </button>
        </header>

        {lockNotice && (
          <p className="notice" role="status">
            {lockNotice}
          </p>
        )}

        <div className="cooking-controls">{controls}</div>

        <details className="cooking-ingredients">
          <summary>Ingredients ({ingredients.length})</summary>
          {ingredients.length ? (
            <ul className="ingredient-list">
              {ingredients.map((i) => (
                <li key={i.position}>
                  {i.text}
                  {i.roundedFrom && <span className="rounded-note"> (rounded from {i.roundedFrom})</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">No ingredients listed.</p>
          )}
        </details>

        <section className="cooking-step" aria-live="polite" aria-atomic="true">
          <h2>{stepLabel(step, count)}</h2>
          <p className="cooking-step-text">{steps[step]}</p>
        </section>

        <progress className="cooking-progress" value={step + 1} max={count} aria-hidden="true" />

        <nav className="cooking-nav" aria-label="Steps">
          <button type="button" className="secondary" onClick={onPrevious} disabled={step === 0}>
            ← Previous
          </button>
          <button type="button" ref={nextRef} onClick={onNext}>
            {last ? 'Finish' : 'Next →'}
          </button>
        </nav>
        <p className="hint cooking-keys">
          {last ? 'Finish ends cooking mode.' : 'You can also use the ← and → keys.'} The screen stays on until you finish,
          exit, switch tabs, or an hour passes.
        </p>
      </div>
    </dialog>
  )
}
