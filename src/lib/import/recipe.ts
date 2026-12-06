// Reading a recipe from a web page's schema.org Recipe markup (REQ-12.6,
// REQ-12.7, REQ-12.8; decision 32). Pure: takes the page's HTML, returns the
// recipe in Forkful's shape. Photos are never taken (REQ-12.7).

import { parseIngredientLine } from '@/lib/ocr/parse'
import { LIMITS, type RecipeInput } from '@/lib/recipes/form'

// --- Text from HTML -------------------------------------------------------------------------

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: '’', nbsp: ' ', ndash: '–', mdash: '—',
  hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', deg: '°', frac12: '½',
  frac14: '¼', frac34: '¾', frac13: '⅓', frac23: '⅔', eacute: 'é', egrave: 'è', ntilde: 'ñ', times: '×',
}

/** Decode HTML character references: &amp;, &#39;, &#x27;, &frac12;, … */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, ref: string) => {
    if (ref[0] === '#') {
      const code = ref[1].toLowerCase() === 'x' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return NAMED[ref.toLowerCase()] ?? whole
  })
}

/** Plain text: tags removed, entities decoded, spaces tidied. */
export function plainText(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  return decodeEntities(String(value).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1') // "quick </b>." → "quick."
    .trim()
}

// --- Finding the Recipe in the page (REQ-12.6) -------------------------------------------------

type Json = Record<string, unknown>

function isRecipe(node: unknown): node is Json {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return false
  const type = (node as Json)['@type']
  const types = Array.isArray(type) ? type : [type]
  return types.some((t) => typeof t === 'string' && t.replace(/^.*[/:]/, '') === 'Recipe')
}

/** The first schema.org Recipe in a JSON-LD value: top level, in a list, or in "@graph" (nested too). */
function findRecipe(node: unknown, depth = 0): Json | null {
  if (depth > 6 || !node || typeof node !== 'object') return null
  if (isRecipe(node)) return node
  const items = Array.isArray(node) ? node : [(node as Json)['@graph'], (node as Json)['mainEntity']]
  for (const item of items) {
    const found = findRecipe(item, depth + 1)
    if (found) return found
  }
  return null
}

/** The page's schema.org Recipe from its JSON-LD scripts, or null when it has none. */
export function extractRecipeJsonLd(html: string): Json | null {
  const scripts = html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)
  for (const [, body] of scripts) {
    let data: unknown
    try {
      data = JSON.parse(body.trim().replace(/^<!--|-->$/g, ''))
    } catch {
      continue // one broken block shouldn't hide another good one
    }
    const recipe = findRecipe(data)
    if (recipe) return recipe
  }
  return null
}

/** A <meta> value from the page, by property or name (e.g. og:site_name). */
export function metaContent(html: string, key: string): string | null {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attr = (name: string) => new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1]
    const which = attr('property') ?? attr('name')
    if (which?.toLowerCase() === key.toLowerCase()) return plainText(attr('content') ?? '') || null
  }
  return null
}

/**
 * A page-level "don't reuse this" signal (BR-3): `noai` in a robots meta tag or
 * in the X-Robots-Tag header. (`noimageai` is about images only; no images are taken.)
 */
export function pageForbidsReuse(html: string, robotsHeader: string | null): boolean {
  const values = [robotsHeader ?? '', metaContent(html, 'robots') ?? '', metaContent(html, 'forkfulbot') ?? '']
  return values.some((v) => /(^|[\s,])noai([\s,]|$)/i.test(v))
}

// --- Turning it into a Forkful recipe ----------------------------------------------------------

/** ISO 8601 durations such as PT1H30M or P0DT45M, in whole minutes. */
export function isoMinutes(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const m = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(value.trim())
  if (!m || value.trim().toUpperCase() === 'P' || value.trim().toUpperCase() === 'PT') return null
  const [d, h, min, s] = m.slice(1).map((x) => Number(x ?? 0))
  const total = Math.round(d * 1440 + h * 60 + min + s / 60)
  return total > 0 && total <= LIMITS.minutes ? total : null
}

/** recipeYield such as 4, "4", "Serves 4", "12 cookies", or ["4", "4 servings"]: the first whole number. */
export function yieldServings(value: unknown): number | null {
  const first = Array.isArray(value) ? value[0] : value
  const m = /\d+/.exec(plainText(first))
  if (!m) return null
  const n = Number(m[0])
  return n >= 1 && n <= LIMITS.servings ? n : null
}

function texts(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(texts)
  if (typeof value === 'string') return value.split(',').map(plainText).filter(Boolean)
  return []
}

/** recipeInstructions as plain steps: a string, a list of strings, HowToStep, or HowToSection. */
export function instructionSteps(value: unknown, depth = 0): string[] {
  if (depth > 5 || value === null || value === undefined) return []
  if (typeof value === 'string') {
    // One block of text: split on line breaks or numbered steps if there are any.
    const parts = value
      .replace(/<\/(p|li)>/gi, '\n')
      .split(/\n+|(?:^|\s)(?=\d{1,2}[.)]\s)/)
      .map((p) => plainText(p).replace(/^\d{1,2}[.)]\s*/, ''))
      .filter(Boolean)
    return parts
  }
  if (Array.isArray(value)) return value.flatMap((v) => instructionSteps(v, depth + 1))
  if (typeof value === 'object') {
    const node = value as Json
    if (node.itemListElement) return instructionSteps(node.itemListElement, depth + 1) // HowToSection
    const text = plainText(node.text ?? node.name ?? '')
    return text ? [text] : []
  }
  return []
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`
}

/** The recipe as read from the page, for the preview (REQ-12.4). */
export type ImportedRecipe = {
  input: RecipeInput // what will be saved
  ingredientLines: string[] // as written on the page
  unsplit: number // lines kept as plain text (REQ-12.8)
  sourceSite: string
  sourceUrl: string
  hadPhoto: boolean // the page has a photo, which isn't taken (REQ-12.7)
}

/**
 * The Forkful recipe in a schema.org Recipe, or the reason it can't be used.
 * Ingredient lines are split as in REQ-4.13 (REQ-12.8); lines that can't be
 * split are kept as written. Long fields are cut to the form's limits.
 */
export function toImportedRecipe(
  recipe: Json,
  sourceUrl: string,
  sourceSite: string,
): { ok: true; recipe: ImportedRecipe } | { ok: false; error: string } {
  const title = clip(plainText(recipe.name ?? recipe.headline), LIMITS.title)
  const ingredientLines = (Array.isArray(recipe.recipeIngredient) ? recipe.recipeIngredient : Array.isArray(recipe.ingredients) ? recipe.ingredients : [])
    .map(plainText)
    .filter(Boolean)
    .slice(0, LIMITS.ingredients)
  const steps = instructionSteps(recipe.recipeInstructions)
    .map((s) => clip(s, LIMITS.step))
    .slice(0, LIMITS.steps)

  const missing = [!title && 'a title', !ingredientLines.length && 'ingredients', !steps.length && 'steps'].filter(Boolean)
  if (missing.length) {
    return { ok: false, error: `The page’s recipe markup has no ${missing.join(' or ')}, so there’s nothing usable to import.` }
  }

  let unsplit = 0
  const ingredients = ingredientLines.map((line) => {
    const p = parseIngredientLine(line)
    if (!p) {
      unsplit++
      return { quantity: null, quantityMax: null, unit: null, name: clip(line, LIMITS.ingredientName), note: null }
    }
    return {
      quantity: p.quantity,
      quantityMax: p.quantityMax,
      unit: p.unit,
      name: clip(p.name, LIMITS.ingredientName),
      note: p.note ? clip(p.note, LIMITS.ingredientNote) : null,
    }
  })

  const cuisine = texts(recipe.recipeCuisine)[0]
  const seen = new Set<string>()
  const tags = [...texts(recipe.recipeCategory), ...texts(recipe.keywords)]
    .map((t) => t.toLowerCase())
    .filter((t) => t.length <= LIMITS.tag && !seen.has(t) && seen.add(t))
    .slice(0, 10)

  return {
    ok: true,
    recipe: {
      input: {
        title,
        description: plainText(recipe.description) ? clip(plainText(recipe.description), LIMITS.description) : null,
        cuisine: cuisine ? clip(cuisine, LIMITS.cuisine) : null,
        servings: yieldServings(recipe.recipeYield),
        prepMinutes: isoMinutes(recipe.prepTime),
        cookMinutes: isoMinutes(recipe.cookTime),
        notes: null,
        tags,
        ingredients,
        steps,
      },
      ingredientLines,
      unsplit,
      sourceSite,
      sourceUrl,
      hadPhoto: Boolean(recipe.image),
    },
  }
}
