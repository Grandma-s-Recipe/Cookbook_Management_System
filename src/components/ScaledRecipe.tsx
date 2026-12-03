'use client'
// The servings control, the unit toggle, and the ingredients and steps they change
// (REQ-1.11 to REQ-1.15; decision 26). Display only: the stored recipe changes only
// if the user keeps the scaled version (REQ-1.14), which the server works out again.
// Without JavaScript the page still shows the recipe as stored.

import Link from 'next/link'
import { useActionState, useId, useState } from 'react'
import { keepScaledAction, type KeepScaledState } from '@/app/recipe/[id]/actions'
import { formatQuantity } from '@/lib/recipes/ingredients'
import type { RecipeView } from '@/lib/recipes/view'
import {
  BATCHES,
  MAX_SERVINGS,
  noScaling,
  parseScale,
  showRecipe,
  UNIT_SYSTEM_LABELS,
  UNIT_SYSTEMS,
  type ScaleChoice,
  type UnitSystem,
} from '@/lib/units'

/** What "keep this version" can do on this page (REQ-1.14). */
export type KeepOption =
  | { kind: 'log-in'; loginHref: string } // catalog recipe, logged out
  | { kind: 'new-copy' } // catalog recipe, room in the Library
  | { kind: 'library-full'; message: string } // catalog recipe, Library full (BR-10)
  | { kind: 'update-own' } // the user's own recipe

type Props = {
  recipe: Pick<RecipeView, 'id' | 'servings' | 'ingredients' | 'steps'>
  initialSystem: UnitSystem // REQ-7.8: the user's profile preference, or "original"
  keep: KeepOption | null
}

export function ScaledRecipe({ recipe, initialSystem, keep }: Props) {
  const id = useId()
  const base = recipe.servings && recipe.servings > 0 ? recipe.servings : null
  const [scale, setScale] = useState<ScaleChoice>(() => noScaling(base))
  const [servingsText, setServingsText] = useState(base ? String(base) : '1')
  const [system, setSystem] = useState<UnitSystem>(initialSystem)

  const shown = showRecipe(recipe, scale, system)
  const servingsInvalid = base !== null && parseScale(servingsText, base) === null
  const scaled = scale.factor !== 1
  const canReset = scaled || system !== initialSystem

  function chooseServings(text: string) {
    setServingsText(text)
    const choice = parseScale(text, base)
    if (choice) setScale(choice)
  }

  function stepServings(by: number) {
    const next = Math.min(MAX_SERVINGS, Math.max(1, (scale.servings ?? 1) + by))
    chooseServings(String(next))
  }

  function reset() {
    setScale(noScaling(base))
    setServingsText(base ? String(base) : '1')
    setSystem(initialSystem)
  }

  const scaleValue = base ? String(scale.servings) : String(scale.factor)
  const status =
    (base ? `Showing amounts for ${scale.servings} ${scale.servings === 1 ? 'serving' : 'servings'}` : `Showing amounts for ${formatQuantity(scale.factor)} × the recipe`) +
    (system === 'original' ? ', in the recipe’s own units.' : `, in ${UNIT_SYSTEM_LABELS[system]} units.`)

  return (
    <>
      <div className="scale-controls">
        {base ? (
          <div className="servings-control">
            <label htmlFor={`${id}-servings`}>Servings</label>
            <div className="stepper">
              <button
                type="button"
                className="secondary"
                aria-label="Fewer servings"
                onClick={() => stepServings(-1)}
                disabled={(scale.servings ?? 1) <= 1}
              >
                −
              </button>
              <input
                id={`${id}-servings`}
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_SERVINGS}
                step={1}
                value={servingsText}
                onChange={(e) => chooseServings(e.target.value)}
                onBlur={() => servingsInvalid && setServingsText(String(scale.servings))}
                aria-invalid={servingsInvalid || undefined}
                aria-describedby={servingsInvalid ? `${id}-servings-error` : undefined}
              />
              <button
                type="button"
                className="secondary"
                aria-label="More servings"
                onClick={() => stepServings(1)}
                disabled={(scale.servings ?? 1) >= MAX_SERVINGS}
              >
                +
              </button>
            </div>
            {servingsInvalid && (
              <p id={`${id}-servings-error`} className="field-error">
                Enter a whole number of servings from 1 to {MAX_SERVINGS}.
              </p>
            )}
          </div>
        ) : (
          <div className="servings-control">
            <label htmlFor={`${id}-batches`}>Make</label>
            <select
              id={`${id}-batches`}
              value={String(scale.factor)}
              onChange={(e) => chooseServings(e.target.value)}
              aria-describedby={`${id}-batches-hint`}
            >
              {BATCHES.map((b) => (
                <option key={b} value={String(b)}>
                  {formatQuantity(b)} × the recipe
                </option>
              ))}
            </select>
            <p id={`${id}-batches-hint`} className="hint">
              This recipe doesn’t say how many it serves, so it scales by batches.
            </p>
          </div>
        )}

        <fieldset className="unit-toggle">
          <legend>Units</legend>
          {UNIT_SYSTEMS.map((s) => (
            <label key={s}>
              <input type="radio" name={`${id}-units`} value={s} checked={system === s} onChange={() => setSystem(s)} />
              {UNIT_SYSTEM_LABELS[s]}
            </label>
          ))}
        </fieldset>

        {canReset && (
          <button type="button" className="link-button" onClick={reset}>
            Reset
          </button>
        )}
      </div>

      <p className="visually-hidden" role="status">
        {status}
      </p>
      {scaled && <p className="hint">Amounts are scaled on this page only. Your saved recipe isn’t changed.</p>}
      {scaled && keep && <KeepScaled recipeId={recipe.id} keep={keep} scale={scaleValue} units={system} />}

      <div className="recipe-body">
        <section aria-labelledby="ingredients-heading">
          <h2 id="ingredients-heading">Ingredients</h2>
          {shown.ingredients.length ? (
            <ul className="ingredient-list">
              {shown.ingredients.map((i) => (
                <li key={i.position}>
                  {i.text}
                  {i.roundedFrom && <span className="rounded-note"> (rounded from {i.roundedFrom})</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">No ingredients listed.</p>
          )}
        </section>

        <section aria-labelledby="steps-heading">
          <h2 id="steps-heading">Steps</h2>
          {shown.steps.length ? (
            <ol className="step-list">
              {shown.steps.map((s, n) => (
                <li key={n}>{s}</li>
              ))}
            </ol>
          ) : (
            <p className="hint">No steps listed.</p>
          )}
        </section>
      </div>
    </>
  )
}

/** REQ-1.14: save the scaled version as a new copy, or update the user's own recipe after confirming. */
function KeepScaled({ recipeId, keep, scale, units }: { recipeId: string; keep: KeepOption; scale: string; units: UnitSystem }) {
  const [state, formAction, pending] = useActionState<KeepScaledState, FormData>(keepScaledAction, {})
  const [confirming, setConfirming] = useState(false)

  if (keep.kind === 'log-in') {
    return (
      <p className="hint keep-scaled">
        <Link href={keep.loginHref}>Log in</Link> to save this scaled version to your Library.
      </p>
    )
  }
  if (keep.kind === 'library-full' || state.full) {
    return (
      <p className="notice keep-scaled" role="status">
        {state.full ? state.error : keep.kind === 'library-full' ? keep.message : ''}{' '}
        <Link href="/library">Delete some recipes in your Library</Link> to save a scaled copy.
      </p>
    )
  }

  const fields = (
    <>
      <input type="hidden" name="recipeId" value={recipeId} />
      <input type="hidden" name="scale" value={scale} />
      <input type="hidden" name="units" value={units} />
    </>
  )

  return (
    <div className="keep-scaled">
      {keep.kind === 'new-copy' ? (
        <form action={formAction}>
          {fields}
          <button type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Save as a new copy'}
          </button>
          <p className="hint">Saves these amounts as a new copy in your Library. It counts toward your recipe limit.</p>
        </form>
      ) : confirming ? (
        <form action={formAction} className="notice" role="group" aria-labelledby={`keep-${recipeId}`}>
          {fields}
          <p id={`keep-${recipeId}`}>
            This replaces the servings and amounts in your recipe with the ones shown here
            {units === 'original' ? '' : `, in ${UNIT_SYSTEM_LABELS[units]} units`}. You can’t undo this.
          </p>
          <div className="keep-buttons">
            <button type="submit" disabled={pending}>
              {pending ? 'Saving…' : 'Yes, update my recipe'}
            </button>
            <button type="button" className="secondary" onClick={() => setConfirming(false)} disabled={pending}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="secondary" onClick={() => setConfirming(true)}>
          Update my recipe to these amounts…
        </button>
      )}
      {state.error && (
        <p className="field-error" role="alert">
          {state.error}
        </p>
      )}
    </div>
  )
}
