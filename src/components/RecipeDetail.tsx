// One recipe page layout for catalog recipes, saved copies, and private recipes
// (REQ-1.5). The page passes in its buttons as `actions`.
// The ingredients and steps, with the servings control and unit toggle, are in
// ScaledRecipe (REQ-1.11 to REQ-1.15). The photo's display version shows when there is
// one (REQ-3.7). ScaledRecipe also has the Cooking Mode and Print buttons (REQ-13.1, REQ-13.7).

import Link from 'next/link'
import type { ReactNode } from 'react'
import { isWebLink } from '@/lib/catalog'
import { formatMinutes, totalMinutes, type RecipeView } from '@/lib/recipes/view'
import type { UnitSystem } from '@/lib/units'
import { ScaledRecipe, type KeepOption } from '@/components/ScaledRecipe'

/** For a saved copy: how the catalog original compares now (REQ-2.6). */
export type OriginalStatus = { status: 'same' | 'updated' | 'unavailable'; catalogId: string }

export function RecipeDetail({
  recipe: r,
  actions,
  original,
  unitSystem = 'original',
  keep = null,
}: {
  recipe: RecipeView
  actions?: ReactNode
  original?: OriginalStatus | null
  unitSystem?: UnitSystem // where the unit toggle starts (REQ-7.8)
  keep?: KeepOption | null // what "keep this scaled version" does here (REQ-1.14)
}) {
  const facts: [string, string][] = []
  if (r.cuisine) facts.push(['Cuisine', r.cuisine]) // servings are in the servings control
  const prep = formatMinutes(r.prepMinutes)
  const cook = formatMinutes(r.cookMinutes)
  const total = formatMinutes(totalMinutes(r))
  if (prep) facts.push(['Prep', prep])
  if (cook) facts.push(['Cook', cook])
  if (total && prep && cook) facts.push(['Total', total])

  return (
    <article className="recipe-detail">
      <header>
        {r.kind !== 'catalog' && (
          <p className="recipe-labels">
            <span className="label">{r.kind === 'saved_copy' ? 'Saved copy' : 'Private'}</span>
            {r.modified && <span className="label label-modified">Modified</span>}
            {original?.status === 'updated' && <span className="label">Original updated</span>}
            {original?.status === 'unavailable' && <span className="label">Original no longer available</span>}
            <span className="hint">Only you can see this recipe.</span>
          </p>
        )}
        {original?.status === 'updated' && (
          <p className="hint">
            The catalog recipe you copied has changed since you saved this copy. Your copy stays as it is.{' '}
            <Link href={`/recipe/${original.catalogId}`}>See the current original</Link>
          </p>
        )}
        {original?.status === 'unavailable' && (
          <p className="hint">The catalog recipe you copied has been removed. Your copy is safe and stays in your Library.</p>
        )}
        <h1>{r.title}</h1>
        {r.photo && (
          // The page's largest element, so it's fetched first (NFR-3: Lighthouse's "LCP request discovery").
          // eslint-disable-next-line @next/next/no-img-element -- already a compressed WebP (at most 100 KB) in Vercel Blob
          <img className="recipe-photo" src={r.photo.url} alt={`Photo of ${r.title}`} fetchPriority="high" />
        )}
        {r.description && <p className="lead">{r.description}</p>}

        {r.source && (
          // BR-8: always show where a recipe came from; link it when it's a real web page.
          <p className="meta">
            {r.kind === 'saved_copy' ? 'Copied from: ' : 'Source: '}
            {isWebLink(r.source.url) ? (
              <a href={r.source.url} rel="noopener noreferrer" target="_blank">
                {r.source.site}
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            ) : (
              r.source.site
            )}
          </p>
        )}

        {facts.length > 0 && (
          <dl className="recipe-facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}

        {r.tags.length > 0 && (
          <ul className="tag-list" aria-label="Tags">
            {r.tags.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}

        {actions && <div className="recipe-actions">{actions}</div>}
      </header>

      {/* NFR-11: on every recipe. */}
      <p className="notice allergen-notice" role="note">
        <strong>Check before you cook:</strong> ingredient and allergen information comes from the recipe’s source
        or its owner, and isn’t checked by Forkful. Read product labels, and ask about allergies when cooking for others.
      </p>

      <ScaledRecipe
        recipe={{ id: r.id, title: r.title, servings: r.servings, ingredients: r.ingredients, steps: r.steps }}
        initialSystem={unitSystem}
        keep={keep}
      />

      {r.notes && (
        <section aria-labelledby="notes-heading" className="recipe-notes">
          <h2 id="notes-heading">My notes</h2>
          <p>{r.notes}</p>
        </section>
      )}
    </article>
  )
}
