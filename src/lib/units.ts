// Servings scaling and US/metric conversion (REQ-1.11 to REQ-1.16, REQ-7.8,
// NFR-31; decision 26).
//
// Pure functions: no database and no React, so the same code runs on the server,
// in the browser, and in the tests. Nothing here changes a stored recipe. The
// recipe page shows the result, and only "keep this version" (REQ-1.14) saves it.

import { buildRawText, formatQuantity } from '@/lib/recipes/ingredients'
import type { IngredientLine, RecipeView } from '@/lib/recipes/view'

// --- Unit systems (REQ-1.15, REQ-7.8) ---------------------------------------

/** The profile preference and the page toggle. "original" shows each recipe's own units. */
export const UNIT_SYSTEMS = ['original', 'us', 'metric'] as const
export type UnitSystem = (typeof UNIT_SYSTEMS)[number]

export const UNIT_SYSTEM_LABELS: Record<UnitSystem, string> = {
  original: 'As written',
  us: 'US',
  metric: 'Metric',
}

export function isUnitSystem(value: unknown): value is UnitSystem {
  return typeof value === 'string' && (UNIT_SYSTEMS as readonly string[]).includes(value)
}

// --- Units (REQ-1.16) ---------------------------------------------------------

type Measure = 'volume' | 'weight'
type System = 'us' | 'metric'
type UnitInfo = { measure: Measure; system: System; size: number } // size in mL (volume) or g (weight)

// Exact US definitions: 1 tsp = 4.92892159375 mL, 1 oz = 28.349523125 g.
const TSP = 4.92892159375
const OZ = 28.349523125

const UNIT_INFO: Record<string, UnitInfo> = {
  tsp: { measure: 'volume', system: 'us', size: TSP },
  tbsp: { measure: 'volume', system: 'us', size: 3 * TSP },
  'fl oz': { measure: 'volume', system: 'us', size: 6 * TSP },
  cup: { measure: 'volume', system: 'us', size: 48 * TSP },
  pint: { measure: 'volume', system: 'us', size: 96 * TSP },
  quart: { measure: 'volume', system: 'us', size: 192 * TSP },
  gallon: { measure: 'volume', system: 'us', size: 768 * TSP },
  ml: { measure: 'volume', system: 'metric', size: 1 },
  l: { measure: 'volume', system: 'metric', size: 1000 },
  oz: { measure: 'weight', system: 'us', size: OZ },
  lb: { measure: 'weight', system: 'us', size: 16 * OZ },
  g: { measure: 'weight', system: 'metric', size: 1 },
  kg: { measure: 'weight', system: 'metric', size: 1000 },
}

/** Units that are counted, like "2 clove garlic". A line with no unit ("2 egg") is counted too (REQ-1.13). */
const COUNTED_UNITS = new Set(['clove', 'can', 'package', 'slice', 'bunch', 'sprig'])

/** What a unit measures, or null for units that are never converted (pinch, clove, can, …). */
export function unitInfo(unit: string | null | undefined): UnitInfo | null {
  if (!unit) return null
  return UNIT_INFO[unit.trim().toLowerCase()] ?? null
}

/** Exact conversion between two units of the same measure: convertAmount(1, 'cup', 'ml') ≈ 236.59. */
export function convertAmount(value: number, from: string, to: string): number {
  const a = unitInfo(from)
  const b = unitInfo(to)
  if (!a || !b || a.measure !== b.measure) throw new Error(`Can't convert ${from} to ${to}`)
  return (value * a.size) / b.size
}

/**
 * The unit to show an amount in, after converting it to `system`.
 * `base` is the amount in mL or g.
 */
function bestUnit(base: number, measure: Measure, system: System): string {
  if (system === 'metric') {
    if (measure === 'volume') return base < 1000 ? 'ml' : 'l'
    return base < 1000 ? 'g' : 'kg'
  }
  if (measure === 'weight') return base < 16 * OZ ? 'oz' : 'lb'
  if (base < 3 * TSP) return 'tsp' // under 1 tbsp
  if (base < 12 * TSP) return 'tbsp' // under 1/4 cup
  if (base < 4 * 48 * TSP) return 'cup' // under 4 cups
  if (base < 4 * 192 * TSP) return 'quart' // under 4 quarts
  return 'gallon'
}

// --- Rounding (REQ-1.12, REQ-1.13) ----------------------------------------------

const KITCHEN_FRACTIONS = [0, 1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1]

/** To the nearest whole number plus 1/8, 1/4, 1/3, 1/2, 2/3, or 3/4. Never rounds a real amount to 0. */
export function roundKitchen(x: number): number {
  if (!(x > 0)) return 0
  const whole = Math.floor(x)
  const rest = x - whole
  let best = 0
  for (const f of KITCHEN_FRACTIONS) if (Math.abs(rest - f) < Math.abs(rest - best)) best = f
  const rounded = whole + best
  return rounded === 0 ? 1 / 8 : rounded
}

/** Whole grams or millilitres, with one decimal place below 10. Never rounds a real amount to 0. */
export function roundMetric(x: number): number {
  if (!(x > 0)) return 0
  if (x < 10) return Math.max(0.1, Math.round(x * 10) / 10)
  return Math.round(x)
}

/** Round an amount for showing in `unit`. */
export function roundAmount(x: number, unit: string | null): number {
  const u = unit?.trim().toLowerCase()
  if (u === 'ml' || u === 'g') return roundMetric(x)
  if (u === 'l' || u === 'kg') return x > 0 ? Math.max(0.01, Math.round(x * 100) / 100) : 0
  return roundKitchen(x)
}

// --- Servings (REQ-1.11) -----------------------------------------------------------

export const MAX_SERVINGS = 1000 // same as the form's limit
/** For a recipe that doesn't say how many it serves: scale by batches instead. */
export const BATCHES = [0.5, 1, 1.5, 2, 3, 4] as const

/** What the servings control is set to. `servings` is null when scaling by batches. */
export type ScaleChoice = { factor: number; servings: number | null }

/** No scaling. */
export function noScaling(baseServings: number | null): ScaleChoice {
  return { factor: 1, servings: baseServings }
}

/**
 * Read the servings control: a whole number of servings (1 to 1000) for a recipe
 * with servings, or one of BATCHES for one without. Null when it isn't valid.
 */
export function parseScale(value: string, baseServings: number | null): ScaleChoice | null {
  const text = value.trim()
  if (baseServings && baseServings > 0) {
    if (!/^\d+$/.test(text)) return null
    const n = Number(text)
    if (n < 1 || n > MAX_SERVINGS) return null
    return { factor: n / baseServings, servings: n }
  }
  const batches = Number(text)
  if (text === '' || !(BATCHES as readonly number[]).includes(batches)) return null
  return { factor: batches, servings: null }
}

// --- Ingredient lines (REQ-1.11 to REQ-1.13, REQ-1.16) -------------------------------

/** An ingredient line as shown after scaling and converting. */
export type ShownIngredient = {
  position: number
  quantity: number | null
  quantityMax: number | null
  unit: string | null
  name: string | null
  note: string | null
  text: string // the line as shown
  roundedFrom: string | null // REQ-1.13: the exact amount, when a counted item was rounded
  changed: boolean // differs from the line as stored
}

function toNumber(value: string | number | null): number | null {
  if (value === null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function unchanged(line: IngredientLine): ShownIngredient {
  return {
    position: line.position,
    quantity: toNumber(line.quantity),
    quantityMax: toNumber(line.quantityMax),
    unit: line.unit,
    name: line.name,
    note: line.note,
    text: line.rawText,
    roundedFrom: null,
    changed: false,
  }
}

/**
 * An amount scaled by `factor` and converted to `system`, before any rounding
 * (this is what NFR-31 checks). Units in the other system are converted and
 * shown in the most natural unit (2 tbsp → about 29.6 ml, 500 g → about 1.1 lb);
 * units already in the system, and units with no conversion, stay as they are.
 */
export function scaleAndConvert(
  value: number,
  unit: string | null,
  factor: number,
  system: UnitSystem,
): { value: number; unit: string | null } {
  const scaled = value * factor
  const info = unitInfo(unit)
  if (!info || system === 'original' || info.system === system) return { value: scaled, unit }
  const to = bestUnit(scaled * info.size, info.measure, system)
  return { value: (scaled * info.size) / UNIT_INFO[to].size, unit: to }
}

/** `value` in `from`, expressed in `to` (the same unit when nothing was converted). */
function convertTo(value: number, from: string | null, to: string | null): number {
  if (from === to) return value
  return convertAmount(value, from!, to!)
}

/**
 * One ingredient line, scaled by `factor` and shown in `system`.
 * - A line with no quantity ("salt, to taste") or that was never split stays as written.
 * - A counted item with a whole-number amount ("2 egg") is rounded to a whole number,
 *   with the exact amount in `roundedFrom` (REQ-1.13).
 * - US amounts are kitchen fractions, metric ones decimals (REQ-1.12).
 * - Units with no conversion (pinch, clove, can, …) keep their unit (REQ-1.16).
 */
export function showIngredient(line: IngredientLine, factor: number, system: UnitSystem): ShownIngredient {
  const q = toNumber(line.quantity)
  if (q === null || !line.name?.trim()) return unchanged(line)
  const qMax = toNumber(line.quantityMax)

  const info = unitInfo(line.unit)
  const convert = info !== null && system !== 'original' && info.system !== system
  if (factor === 1 && !convert) return unchanged(line)

  // Both ends of a range use the unit picked for the lower amount.
  const { value: low, unit } = scaleAndConvert(q, line.unit, factor, system)
  const high = qMax === null ? null : convertTo(qMax * factor, line.unit, unit)

  const counted =
    (!line.unit?.trim() || COUNTED_UNITS.has(line.unit.trim().toLowerCase())) &&
    Number.isInteger(q) &&
    (qMax === null || Number.isInteger(qMax))

  let quantity: number
  let quantityMax: number | null
  let roundedFrom: string | null = null
  if (counted) {
    quantity = Math.max(1, Math.round(low))
    quantityMax = high === null ? null : Math.max(1, Math.round(high))
    const wasRounded = Math.abs(quantity - low) > 1e-9 || (high !== null && Math.abs(quantityMax! - high) > 1e-9)
    if (wasRounded) roundedFrom = high === null ? formatQuantity(low) : `${formatQuantity(low)}-${formatQuantity(high)}`
  } else {
    quantity = roundAmount(low, unit)
    quantityMax = high === null ? null : roundAmount(high, unit)
  }
  if (quantityMax !== null && quantityMax <= quantity) quantityMax = null // "1-1 egg" is just "1 egg"

  const text = buildRawText({ quantity, quantityMax, unit, name: line.name, note: line.note })
  return {
    position: line.position,
    quantity,
    quantityMax,
    unit,
    name: line.name,
    note: line.note,
    text,
    roundedFrom,
    changed: text !== line.rawText.trim(),
  }
}

// --- Oven temperatures in the steps (REQ-1.16) ------------------------------------------

export function celsiusFromFahrenheit(f: number): number {
  return ((f - 32) * 5) / 9
}

export function fahrenheitFromCelsius(c: number): number {
  return (c * 9) / 5 + 32
}

/** Oven temperatures to the nearest 5 °C or 25 °F, as ovens are set; lower ones (meat, sugar) to the degree. */
function showTemperature(value: number, unit: 'F' | 'C'): string {
  let n: number
  if (unit === 'C') n = value >= 100 ? Math.round(value / 5) * 5 : Math.round(value)
  else n = value >= 200 ? Math.round(value / 25) * 25 : Math.round(value)
  return `${n}°${unit}`
}

// "350°F", "350 °F", "350° F", optionally followed by the other scale in brackets: "350°F (175°C)".
const TEMPERATURE = /(\d+(?:\.\d+)?)\s?°\s?([FCfc])\b(?:\s*\(\s*(\d+(?:\.\d+)?)\s?°\s?([FCfc])\s*\))?/g

/**
 * Convert temperatures written as a number followed by °F or °C in a step
 * (REQ-1.16). When a step already gives both ("350°F (175°C)"), only the one in
 * the chosen system is kept. "original" leaves the step as written.
 */
export function convertTemperatures(text: string, system: UnitSystem): string {
  if (system === 'original') return text
  const want = system === 'us' ? 'F' : 'C'

  const one = (num: string, unitText: string): string => {
    const unit = unitText.toUpperCase() as 'F' | 'C'
    const value = Number(num)
    if (unit === want) return `${num}°${unit}`
    return unit === 'F' ? showTemperature(celsiusFromFahrenheit(value), 'C') : showTemperature(fahrenheitFromCelsius(value), 'F')
  }

  return text.replace(TEMPERATURE, (_match, n1: string, u1: string, n2?: string, u2?: string) => {
    if (n2 === undefined || u2 === undefined) return one(n1, u1)
    if (u1.toUpperCase() !== u2.toUpperCase()) {
      // Both scales given: keep the one asked for.
      return u1.toUpperCase() === want ? `${n1}°${want}` : `${n2}°${want}`
    }
    return `${one(n1, u1)} (${one(n2, u2)})`
  })
}

// --- A whole recipe ---------------------------------------------------------------

export type ShownRecipe = {
  servings: number | null
  ingredients: ShownIngredient[]
  steps: string[]
  changed: boolean // anything differs from the recipe as stored
}

/** A recipe's ingredients and steps as shown for a servings choice and unit system. */
export function showRecipe(
  r: Pick<RecipeView, 'servings' | 'ingredients' | 'steps'>,
  scale: ScaleChoice,
  system: UnitSystem,
): ShownRecipe {
  const ingredients = r.ingredients.map((line) => showIngredient(line, scale.factor, system))
  const steps = r.steps.map((s) => convertTemperatures(s, system))
  const servings = scale.servings ?? r.servings
  const changed =
    servings !== r.servings ||
    scale.factor !== 1 ||
    ingredients.some((i) => i.changed) ||
    steps.some((s, n) => s !== r.steps[n])
  return { servings, ingredients, steps, changed }
}

/**
 * The recipe as shown, ready to keep (REQ-1.14): the rounded amounts, the chosen
 * units, the converted temperatures, and the new number of servings. Counted
 * items keep their rounded amount; the "rounded from" note isn't stored.
 */
export function scaledVersion(r: RecipeView, scale: ScaleChoice, system: UnitSystem): RecipeView {
  const shown = showRecipe(r, scale, system)
  return {
    ...r,
    servings: shown.servings,
    ingredients: shown.ingredients.map((i, n) =>
      i.changed
        ? {
            position: i.position,
            quantity: i.quantity === null ? null : String(i.quantity),
            quantityMax: i.quantityMax === null ? null : String(i.quantityMax),
            unit: i.unit,
            name: i.name,
            note: i.note,
            rawText: i.text,
          }
        : r.ingredients[n],
    ),
    steps: shown.steps,
  }
}
