// Turning OCR text into a recipe for the review form (REQ-4.6, REQ-4.13; decision 27).
//
// Pure functions: no browser, no database, so they're easy to test with real
// OCR output (tests/fixtures/ocr/). The user always checks the result in the
// review form before saving (REQ-4.8), so these aim to get most of it right,
// and anything they can't read is kept as plain text rather than guessed.

import { emptyDraft, type RecipeDraft } from '@/lib/recipes/form'
import { formatAmount } from '@/lib/recipes/ingredients'

// --- Cleaning up a line ---------------------------------------------------------

const UNICODE_FRACTIONS: Record<string, string> = {
  '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8',
}

// Bullets as printed, and as OCR often reads them ("e", "¢", "°", "«").
const BULLET = /^(?:[•·∙●○◦▪▫■□‣⁃➢►▶*»«°¢©®✓✔-]|[–—])\s+/
// A lone "e" or "o" before an amount is almost always a misread bullet: "e 2 cups flour".
const LETTER_BULLET = /^[eoc]\s+(?=[\d½⅓⅔¼¾⅛⅜⅝⅞])/

/** Tidy one line of OCR text: spaces, quotes, dashes, fraction characters, bullets. */
export function cleanLine(line: string): string {
  let t = line.normalize('NFC')
  t = t.replace(/[‘’‛`]/g, '’').replace(/[“”„]/g, '"')
  t = t.replace(/⁄/g, '/') // fraction slash
  // "2¼" -> "2 1/4", "¼" -> "1/4"
  t = t.replace(/(\d)?([½⅓⅔¼¾⅛⅜⅝⅞])/g, (_m, d: string | undefined, f: string) => `${d ? `${d} ` : ''}${UNICODE_FRACTIONS[f]}`)
  t = t.replace(/[\t ]+/g, ' ').trim()
  t = t.replace(BULLET, '').replace(LETTER_BULLET, '')
  return t
}

// --- One ingredient line (REQ-4.13) ------------------------------------------------

/** An ingredient line split into parts. `unit` is one of UNITS, or null. */
export type ParsedIngredient = {
  quantity: number | null
  quantityMax: number | null
  unit: string | null
  name: string
  note: string | null
}

// Unit words, lower case and without a final ".", mapped to the form's units (REQ-3.9).
const UNIT_WORDS: Record<string, string> = {
  tsp: 'tsp', tsps: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
  tbsp: 'tbsp', tbsps: 'tbsp', tbs: 'tbsp', tbl: 'tbsp', tbls: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp',
  c: 'cup', cup: 'cup', cups: 'cup',
  pt: 'pint', pint: 'pint', pints: 'pint',
  qt: 'quart', qts: 'quart', quart: 'quart', quarts: 'quart',
  gal: 'gallon', gallon: 'gallon', gallons: 'gallon',
  ml: 'ml', milliliter: 'ml', milliliters: 'ml', millilitre: 'ml', millilitres: 'ml',
  l: 'l', liter: 'l', liters: 'l', litre: 'l', litres: 'l',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  g: 'g', gr: 'g', gram: 'g', grams: 'g',
  kg: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  pinch: 'pinch', pinches: 'pinch',
  dash: 'dash', dashes: 'dash',
  clove: 'clove', cloves: 'clove',
  can: 'can', cans: 'can', tin: 'can', tins: 'can',
  package: 'package', packages: 'package', pkg: 'package', pkgs: 'package', packet: 'package', packets: 'package',
  slice: 'slice', slices: 'slice',
  stick: 'stick', sticks: 'stick',
  bunch: 'bunch', bunches: 'bunch',
  sprig: 'sprig', sprigs: 'sprig',
}

/** The unit at the start of `rest`, and what follows it. Capital "T" is tablespoon, small "t" teaspoon. */
function readUnit(rest: string): { unit: string; after: string } | null {
  const fl = /^(?:fl\.?\s*oz\.?|fluid\s+ounces?)(?=\s|$)/i.exec(rest)
  if (fl) return { unit: 'fl oz', after: rest.slice(fl[0].length).trim() }
  const m = /^([A-Za-z]+)\.?(?=\s|$|,)/.exec(rest)
  if (!m) return null
  const word = m[1]
  let unit: string | undefined
  if (word === 'T' || word === 'TB' || word === 'Tb') unit = 'tbsp'
  else if (word === 't') unit = 'tsp'
  else unit = UNIT_WORDS[word.toLowerCase()]
  if (!unit) return null
  // "c" and "l" on their own are only units when something follows ("1 c flour", not "1 l").
  const after = rest.slice(m[0].length).trim()
  if ((unit === 'cup' || unit === 'l') && word.length === 1 && !after) return null
  return { unit, after }
}

const NUMBER = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?|\.\d+)`
const AMOUNT = new RegExp(String.raw`^(${NUMBER})(?:\s*(?:-|–|—|to|or)\s*(${NUMBER}))?(?=\s|$|[a-zA-Z(])`)

/** "1 1/2" -> 1.5. OCR often drops the space: "11/2" is read as 1 1/2, never 5.5. */
function readNumber(text: string): number {
  const t = text.replace(/\s+/g, ' ').trim()
  const squashed = /^(\d)(\d)\/([2348])$/.exec(t)
  if (squashed && Number(squashed[2]) < Number(squashed[3])) {
    return Number(squashed[1]) + Number(squashed[2]) / Number(squashed[3])
  }
  let m = /^(\d+) (\d+)\/(\d+)$/.exec(t)
  if (m) return Number(m[3]) ? Number(m[1]) + Number(m[2]) / Number(m[3]) : Number.NaN
  m = /^(\d+)\/(\d+)$/.exec(t)
  if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : Number.NaN
  return Number(t)
}

/**
 * Split one ingredient line into quantity (with fractions and ranges), unit, name,
 * and note (REQ-4.13): "1 1/2 cups flour, sifted", "2-3 cloves garlic",
 * "1 (15 oz) can black beans, drained". Returns null when it can't be split; the
 * line is then kept as plain text, and isn't scaled or converted.
 */
export function parseIngredientLine(raw: string): ParsedIngredient | null {
  let text = cleanLine(raw)
  if (!/[A-Za-zÀ-ÿ]/.test(text)) return null // no words at all

  // Bracketed parts become part of the note: "(15 oz)", "(optional)".
  const bracketed: string[] = []
  text = text
    .replace(/\(([^()]*)\)/g, (_m, inner: string) => {
      if (inner.trim()) bracketed.push(inner.trim())
      return ' '
    })
    .replace(/\s+/g, ' ')
    .trim()

  // "l cup" / "I cup": a 1 misread as a letter, before a unit.
  const misreadOne = /^[lI|]\s+(?=\S)/.exec(text)
  if (misreadOne && readUnit(text.slice(misreadOne[0].length))) text = `1 ${text.slice(misreadOne[0].length)}`

  let quantity: number | null = null
  let quantityMax: number | null = null
  let unit: string | null = null
  const amount = AMOUNT.exec(text)
  if (amount) {
    quantity = readNumber(amount[1])
    quantityMax = amount[2] ? readNumber(amount[2]) : null
    if (!Number.isFinite(quantity) || (quantityMax !== null && !Number.isFinite(quantityMax))) return null
    if (quantityMax !== null && quantityMax <= quantity) quantityMax = null
    text = text.slice(amount[0].length).trim()
    const u = readUnit(text)
    if (u) {
      unit = u.unit
      text = u.after
    }
    text = text.replace(/^of\s+/i, '') // "2 cups of flour"
  }

  let name = text
  let note: string | null = null
  const comma = text.indexOf(',')
  if (comma >= 0) {
    name = text.slice(0, comma).trim()
    note = text.slice(comma + 1).trim() || null
  }
  if (bracketed.length) note = [bracketed.join(', '), note].filter(Boolean).join(', ')
  name = name.replace(/[,;:.]+$/, '').trim()
  if (!name || !/[A-Za-zÀ-ÿ]/.test(name)) return null
  return { quantity, quantityMax, unit, name, note: note || null }
}

// --- The whole page (REQ-4.6) ----------------------------------------------------------

const INGREDIENT_HEADING =
  /^(?:ingredients?|you(?:’ll| will) need|what you(?:’ll| will)? need|shopping list)\s*:?$/i
const STEP_HEADING =
  /^(?:directions?|instructions?|method|steps?|preparation|procedure|how to make it|to make)\s*:?$/i
const STEP_NUMBER = /^(?:step\s*)?(\d{1,2})\s*[.):]\s*(.*)$/i
// OCR sometimes keeps the dot but loses the number: ". Whisk the flour".
const LOST_NUMBER = /^[.,·]\s+(?=[A-Z])/
const STARTS_WITH_AMOUNT = /^(?:\d|[lI]\s+[a-z])/

const DURATION = String.raw`(?:(\d+)\s*(?:hours?|hrs|hr|h)\b\.?)?\s*(?:(\d+)\s*(?:minutes?|mins|min|m)\b\.?)?` // longest first
const SERVINGS = /\b(?:serves|servings?|yields?|makes)\s*:?\s*(\d+)/i
const PREP = new RegExp(String.raw`\bprep(?:aration)?\b(?:\s*time)?\s*:?\s*${DURATION}`, 'i')
const COOK = new RegExp(String.raw`\b(?:cook(?:ing)?|bak(?:e|ing))\b(?:\s*time)?\s*:?\s*${DURATION}`, 'i')

function minutesFrom(m: RegExpExecArray | null): number | null {
  if (!m || (!m[1] && !m[2])) return null
  return Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)
}

/** The recipe as read from the page, before the user checks it. */
export type ScannedRecipe = {
  title: string
  description: string
  servings: number | null
  prepMinutes: number | null
  cookMinutes: number | null
  ingredientLines: string[]
  steps: string[]
  recipeCount: number // how many recipes the text seems to hold; only the first is used
}

const isMeta = (line: string) => SERVINGS.test(line) || minutesFrom(PREP.exec(line)) !== null || minutesFrom(COOK.exec(line)) !== null
/** A line that could be a recipe title: short, starts with a capital, no closing punctuation. */
const looksLikeTitle = (line: string) =>
  line.length <= 80 && /^[A-Z0-9À-Ý]/.test(line) && !/[.!?:;,]$/.test(line) && !STEP_NUMBER.test(line) && !isMeta(line) &&
  !INGREDIENT_HEADING.test(line) && !STEP_HEADING.test(line)

/**
 * Where the recipe whose "Ingredients" heading is at `headingAt` starts: its title,
 * found by going up past its description and servings/time lines (at most 4 lines).
 * If no title is found, the recipe is taken to start at the heading.
 */
function startOfRecipe(lines: string[], headingAt: number): number {
  let seen = 0
  for (let i = headingAt - 1; i >= 0 && seen < 4; i--) {
    const line = lines[i]
    if (!line) continue
    if (STEP_NUMBER.test(line) || STEP_HEADING.test(line) || INGREDIENT_HEADING.test(line)) break
    if (looksLikeTitle(line)) return i
    seen++
  }
  return headingAt
}

/** Turn step lines into steps: numbered ("1.", "Step 2:") or, without numbers, sentences ending in "." */
function joinSteps(lines: string[]): string[] {
  const steps: string[] = []
  const numbered = lines.some((l) => STEP_NUMBER.test(l))
  let current = ''
  const finish = () => {
    if (current.trim()) steps.push(current.trim())
    current = ''
  }
  for (const line of lines) {
    if (!line) {
      if (!numbered) finish() // a blank line ends a paragraph
      continue
    }
    const n = STEP_NUMBER.exec(line)
    if (numbered && (n || LOST_NUMBER.test(line))) {
      finish()
      current = n ? n[2] : line.replace(LOST_NUMBER, '')
      continue
    }
    current = current ? `${current} ${line}` : line
    if (!numbered && /[.!?]["’)]?$/.test(line)) finish()
  }
  finish()
  return steps.map((s) => s.replace(/\s+/g, ' ').replace(/([a-z])- ([a-z])/g, '$1$2')) // join words split across lines
}

/** Join an ingredient line that wrapped onto the next one ("1 cup grated", "cheese"). */
function joinIngredients(lines: string[]): string[] {
  const out: string[] = []
  for (const line of lines) {
    if (!line) continue
    const prev = out[out.length - 1]
    const continues = prev !== undefined && /^[a-z(]/.test(line) && /(?:,|\band|\bor|\bof)$/.test(prev)
    if (continues) out[out.length - 1] = `${prev} ${line}`
    else out.push(line)
  }
  return out
}

/**
 * Split the OCR text of a recipe page into title, description, servings and
 * times, ingredient lines, and steps (REQ-4.6). Uses headings like "Ingredients"
 * and "Directions" when the page has them, and the shape of each line when not.
 */
export function splitRecipeText(text: string): ScannedRecipe {
  let lines = text.split(/\r?\n/).map(cleanLine)

  // One recipe per scan (UC-4). With several "Ingredients" headings (a cookbook
  // spread, or a PDF of several recipes), keep only the first recipe.
  const ingredientHeadings = lines.flatMap((l, i) => (INGREDIENT_HEADING.test(l) ? [i] : []))
  const recipeCount = Math.max(1, ingredientHeadings.length)
  if (ingredientHeadings.length > 1) lines = lines.slice(0, startOfRecipe(lines, ingredientHeadings[1]))

  const ingAt = lines.findIndex((l) => INGREDIENT_HEADING.test(l))
  const stepAt = lines.findIndex((l, i) => STEP_HEADING.test(l) && i > ingAt)

  let header: string[]
  let ingredientPart: string[]
  let stepPart: string[]

  if (ingAt >= 0 || stepAt >= 0) {
    const firstHeading = ingAt >= 0 ? ingAt : stepAt
    header = lines.slice(0, firstHeading)
    ingredientPart = ingAt >= 0 ? lines.slice(ingAt + 1, stepAt >= 0 ? stepAt : undefined) : []
    stepPart = stepAt >= 0 ? lines.slice(stepAt + 1) : []
    if (ingAt < 0) {
      // Steps heading only: amounts before it are ingredients, the rest is the header.
      const firstAmount = header.findIndex((l, i) => i > 0 && STARTS_WITH_AMOUNT.test(l))
      if (firstAmount > 0) {
        ingredientPart = header.slice(firstAmount)
        header = header.slice(0, firstAmount)
      }
    }
  } else {
    // No headings: the title first, then lines that start with an amount are
    // ingredients, and what comes after the last of them is steps.
    const first = lines.findIndex(Boolean)
    const rest = first >= 0 ? lines.slice(first + 1) : []
    const amountLines = rest.map((l, i) => (STARTS_WITH_AMOUNT.test(l) && !STEP_NUMBER.test(l) ? i : -1)).filter((i) => i >= 0)
    if (amountLines.length) {
      const start = amountLines[0]
      const end = amountLines[amountLines.length - 1]
      header = lines.slice(0, first + 1 + start)
      ingredientPart = rest.slice(start, end + 1)
      stepPart = rest.slice(end + 1)
    } else {
      header = first >= 0 ? lines.slice(0, first + 1) : []
      ingredientPart = []
      stepPart = rest
    }
  }

  const headerLines = header.filter(Boolean)
  const title = headerLines[0] ?? ''
  let servings: number | null = null
  let prepMinutes: number | null = null
  let cookMinutes: number | null = null
  const description: string[] = []
  for (const line of headerLines.slice(1)) {
    const s = SERVINGS.exec(line)
    const p = PREP.exec(line)
    const c = COOK.exec(line)
    if (s && servings === null) servings = Number(s[1])
    if (minutesFrom(p) !== null && prepMinutes === null) prepMinutes = minutesFrom(p)
    if (minutesFrom(c) !== null && cookMinutes === null) cookMinutes = minutesFrom(c)
    const leftover = line.replace(SERVINGS, '').replace(PREP, '').replace(COOK, '').replace(/\b(?:cookies|servings?|people|total|time)\b/gi, '')
    if (!(s || p || c) || /[A-Za-z]{3,}/.test(leftover)) description.push(line) // a line that's only servings/times isn't description
  }

  return {
    title,
    description: description.join(' '),
    servings,
    prepMinutes,
    cookMinutes,
    ingredientLines: joinIngredients(ingredientPart),
    steps: joinSteps(stepPart),
    recipeCount,
  }
}

/**
 * The review form's starting values for a scanned page (REQ-4.6, REQ-4.13).
 * `unsplit` counts ingredient lines kept as plain text, to point the user at them;
 * `recipeCount` above 1 means the text held more recipes than the one filled in.
 */
export function draftFromScan(text: string): { draft: RecipeDraft; unsplit: number; recipeCount: number } {
  const r = splitRecipeText(text)
  let unsplit = 0
  const ingredients = r.ingredientLines.map((line) => {
    const p = parseIngredientLine(line)
    if (!p) {
      unsplit++
      return { quantity: '', quantityMax: '', unit: '', name: line, note: '' }
    }
    return {
      quantity: p.quantity === null ? '' : formatAmount(p.quantity, p.unit),
      quantityMax: p.quantityMax === null ? '' : formatAmount(p.quantityMax, p.unit),
      unit: p.unit ?? '',
      name: p.name,
      note: p.note ?? '',
    }
  })
  const empty = emptyDraft()
  return {
    recipeCount: r.recipeCount,
    draft: {
      ...empty,
      title: r.title,
      description: r.description,
      servings: r.servings === null ? '' : String(r.servings),
      prepMinutes: r.prepMinutes === null ? '' : String(r.prepMinutes),
      cookMinutes: r.cookMinutes === null ? '' : String(r.cookMinutes),
      ingredients: ingredients.length ? ingredients : empty.ingredients,
      steps: r.steps.length ? r.steps : empty.steps,
    },
    unsplit,
  }
}
