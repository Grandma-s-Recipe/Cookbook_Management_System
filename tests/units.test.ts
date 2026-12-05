/** @jest-environment node */
// Servings scaling and US/metric conversion (REQ-1.11 to REQ-1.16, NFR-31).
import {
  BATCHES,
  celsiusFromFahrenheit,
  convertAmount,
  convertTemperatures,
  fahrenheitFromCelsius,
  isUnitSystem,
  noScaling,
  parseScale,
  roundAmount,
  roundKitchen,
  roundMetric,
  scaleAndConvert,
  scaledVersion,
  showIngredient,
  showRecipe,
  unitInfo,
  type UnitSystem,
} from '../src/lib/units'
import type { IngredientLine, RecipeView } from '../src/lib/recipes/view'

/** Within 1% of the expected value (NFR-31). */
function expectWithin1Percent(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(Math.abs(expected) * 0.01)
}

// --- NFR-31: the conversion table ---------------------------------------------
// Expected values come from standard conversion tables (1 cup = 236.59 mL,
// 1 oz = 28.35 g, and so on), not from the code, and are checked before rounding.
// [quantity, unit, scale factor, shown in, expected amount, expected unit]
type Row = [number, string, number, UnitSystem, number, string]

const TABLE: Row[] = [
  // US to metric
  [1, 'tsp', 1, 'metric', 4.93, 'ml'],
  [0.5, 'tsp', 1, 'metric', 2.46, 'ml'],
  [1, 'tbsp', 1, 'metric', 14.79, 'ml'],
  [2, 'tbsp', 1, 'metric', 29.57, 'ml'],
  [1, 'fl oz', 1, 'metric', 29.57, 'ml'],
  [8, 'fl oz', 1, 'metric', 236.6, 'ml'],
  [0.25, 'cup', 1, 'metric', 59.15, 'ml'],
  [1 / 3, 'cup', 1, 'metric', 78.86, 'ml'],
  [0.5, 'cup', 1, 'metric', 118.3, 'ml'],
  [1, 'cup', 1, 'metric', 236.6, 'ml'],
  [3, 'cup', 1, 'metric', 709.8, 'ml'],
  [4, 'cup', 1, 'metric', 946.4, 'ml'],
  [5, 'cup', 1, 'metric', 1.183, 'l'],
  [1, 'pint', 1, 'metric', 473.2, 'ml'],
  [1, 'quart', 1, 'metric', 946.4, 'ml'],
  [2, 'quart', 1, 'metric', 1.893, 'l'],
  [1, 'gallon', 1, 'metric', 3.785, 'l'],
  [1, 'oz', 1, 'metric', 28.35, 'g'],
  [4, 'oz', 1, 'metric', 113.4, 'g'],
  [8, 'oz', 1, 'metric', 226.8, 'g'],
  [1, 'lb', 1, 'metric', 453.6, 'g'],
  [2, 'lb', 1, 'metric', 907.2, 'g'],
  [2.5, 'lb', 1, 'metric', 1.134, 'kg'],
  [3, 'lb', 1, 'metric', 1.361, 'kg'],
  // metric to US
  [5, 'ml', 1, 'us', 1.014, 'tsp'],
  [15, 'ml', 1, 'us', 1.014, 'tbsp'],
  [30, 'ml', 1, 'us', 2.029, 'tbsp'],
  [60, 'ml', 1, 'us', 0.2536, 'cup'],
  [100, 'ml', 1, 'us', 0.4227, 'cup'],
  [250, 'ml', 1, 'us', 1.057, 'cup'],
  [500, 'ml', 1, 'us', 2.113, 'cup'],
  [1, 'l', 1, 'us', 1.057, 'quart'],
  [2, 'l', 1, 'us', 2.113, 'quart'],
  [4, 'l', 1, 'us', 1.057, 'gallon'],
  [10, 'g', 1, 'us', 0.3527, 'oz'],
  [100, 'g', 1, 'us', 3.527, 'oz'],
  [250, 'g', 1, 'us', 8.818, 'oz'],
  [454, 'g', 1, 'us', 1.001, 'lb'],
  [500, 'g', 1, 'us', 1.102, 'lb'],
  [1, 'kg', 1, 'us', 2.205, 'lb'],
  [1.5, 'kg', 1, 'us', 3.307, 'lb'],
  // scaling only
  [2, 'cup', 2, 'original', 4, 'cup'],
  [0.75, 'cup', 6 / 4, 'original', 1.125, 'cup'],
  [1, 'tbsp', 0.5, 'original', 0.5, 'tbsp'],
  [200, 'g', 1.5, 'original', 300, 'g'],
  [1, 'l', 0.25, 'original', 0.25, 'l'],
  [3, 'clove', 6 / 4, 'metric', 4.5, 'clove'], // no conversion for cloves
  [2, 'cup', 3, 'us', 6, 'cup'], // already US
  // scaling and converting together
  [1, 'cup', 2, 'metric', 473.2, 'ml'],
  [1, 'lb', 3, 'metric', 1.361, 'kg'],
  [250, 'ml', 0.5, 'us', 0.5283, 'cup'],
  [2, 'tbsp', 8 / 4, 'metric', 59.15, 'ml'],
  [500, 'g', 2 / 4, 'us', 8.818, 'oz'],
  [1.5, 'cup', 2 / 6, 'metric', 118.3, 'ml'],
]

test('the conversion table has at least 50 cases (NFR-31)', () => {
  expect(TABLE.length).toBeGreaterThanOrEqual(50)
})

test.each(TABLE)('%p %s × %p in %s is about %p %s (NFR-31)', (q, unit, factor, system, expected, expectedUnit) => {
  const result = scaleAndConvert(q, unit, factor, system)
  expect(result.unit).toBe(expectedUnit)
  expectWithin1Percent(result.value, expected)
})

test.each([
  [350, 176.7],
  [375, 190.6],
  [400, 204.4],
  [425, 218.3],
  [450, 232.2],
  [160, 71.1],
])('%p °F is about %p °C (NFR-31)', (f, c) => {
  expectWithin1Percent(celsiusFromFahrenheit(f), c)
  expectWithin1Percent(fahrenheitFromCelsius(c), f)
})

// --- Units ----------------------------------------------------------------------------

test('converts only within the same kind of measure (REQ-1.16)', () => {
  expectWithin1Percent(convertAmount(1, 'cup', 'tbsp'), 16)
  expectWithin1Percent(convertAmount(1, 'lb', 'oz'), 16)
  expect(() => convertAmount(1, 'cup', 'g')).toThrow() // volume to weight is a future feature
  expect(() => convertAmount(1, 'pinch', 'ml')).toThrow()
  expect(unitInfo('clove')).toBeNull()
  expect(unitInfo(' Cup ')).not.toBeNull()
  expect(isUnitSystem('metric')).toBe(true)
  expect(isUnitSystem('imperial')).toBe(false)
})

// --- Rounding (REQ-1.12) ------------------------------------------------------------

test('US amounts round to kitchen fractions', () => {
  expect(roundKitchen(1.06)).toBe(1)
  expect(roundKitchen(0.3)).toBeCloseTo(1 / 3)
  expect(roundKitchen(0.62)).toBeCloseTo(2 / 3)
  expect(roundKitchen(1.13)).toBe(1.125)
  expect(roundKitchen(2.8)).toBe(2.75)
  expect(roundKitchen(2.95)).toBe(3)
  expect(roundKitchen(0.03)).toBe(0.125) // a real amount never becomes 0
  expect(roundKitchen(0)).toBe(0)
})

test('metric amounts are whole numbers, with one decimal place below 10', () => {
  expect(roundMetric(236.588)).toBe(237)
  expect(roundMetric(4.929)).toBe(4.9)
  expect(roundMetric(9.96)).toBe(10)
  expect(roundMetric(0.02)).toBe(0.1)
  expect(roundAmount(1.1829, 'l')).toBe(1.18)
  expect(roundAmount(0.3527, 'oz')).toBeCloseTo(1 / 3)
})

// --- Ingredient lines ----------------------------------------------------------------

function line(parts: Partial<IngredientLine> & { rawText: string }): IngredientLine {
  return { position: 1, quantity: null, quantityMax: null, unit: null, name: null, note: null, ...parts }
}

const milk = line({ quantity: '1', unit: 'cup', name: 'milk', rawText: '1 cup milk' })
const eggs = line({ quantity: '2', name: 'egg', rawText: '2 egg' })

test('unchanged when nothing is scaled or converted', () => {
  expect(showIngredient(milk, 1, 'original')).toMatchObject({ text: '1 cup milk', changed: false })
  expect(showIngredient(milk, 1, 'us')).toMatchObject({ text: '1 cup milk', changed: false })
})

test('scaled amounts are shown as kitchen fractions (REQ-1.11, REQ-1.12)', () => {
  expect(showIngredient(milk, 1.5, 'original').text).toBe('1 1/2 cup milk')
  expect(showIngredient(milk, 1 / 3, 'original').text).toBe('1/3 cup milk')
  const butter = line({ quantity: '6', unit: 'tbsp', name: 'butter', rawText: '6 tbsp butter' })
  expect(showIngredient(butter, 0.25, 'original').text).toBe('1 1/2 tbsp butter')
})

test('converted amounts use a natural unit and their own rounding (REQ-1.12, REQ-1.15)', () => {
  expect(showIngredient(milk, 1, 'metric')).toMatchObject({ text: '237 ml milk', quantity: 237, unit: 'ml', changed: true })
  const salt = line({ quantity: '0.5', unit: 'tsp', name: 'salt', rawText: '1/2 tsp salt' })
  expect(showIngredient(salt, 1, 'metric').text).toBe('2.5 ml salt')
  const stock = line({ quantity: '1', unit: 'l', name: 'stock', rawText: '1 l stock' })
  expect(showIngredient(stock, 1, 'us').text).toBe('1 quart stock')
  const flour = line({ quantity: '250', unit: 'g', name: 'flour', rawText: '250 g flour' })
  expect(showIngredient(flour, 1, 'us').text).toBe('8 3/4 oz flour')
  expect(showIngredient(flour, 2, 'original').text).toBe('500 g flour')
})

test('both ends of a range are scaled and use one unit', () => {
  const tomatoes = line({ quantity: '1.5', quantityMax: '2', unit: 'lb', name: 'tomatoes', note: 'chopped', rawText: '1 1/2-2 lb tomatoes, chopped' })
  expect(showIngredient(tomatoes, 2, 'original').text).toBe('3-4 lb tomatoes, chopped')
  expect(showIngredient(tomatoes, 1, 'metric').text).toBe('680-907 g tomatoes, chopped')
})

test('lines without a quantity, and lines never split, stay as written (REQ-1.13, REQ-4.13)', () => {
  const salt = line({ name: 'salt and pepper', note: 'to taste', rawText: 'salt and pepper, to taste' })
  expect(showIngredient(salt, 3, 'metric')).toMatchObject({ text: 'salt and pepper, to taste', changed: false })
  const loose = line({ quantity: null, rawText: 'A handful of fresh herbs' })
  expect(showIngredient(loose, 2, 'us').text).toBe('A handful of fresh herbs')
})

test('counted items round to whole numbers with a note (REQ-1.13)', () => {
  expect(showIngredient(eggs, 1.5, 'original')).toMatchObject({ text: '3 egg', roundedFrom: null })
  expect(showIngredient(eggs, 1.25, 'original')).toMatchObject({ text: '3 egg', roundedFrom: '2 1/2' })
  expect(showIngredient(eggs, 0.25, 'original')).toMatchObject({ text: '1 egg', roundedFrom: '1/2' }) // never 0 eggs
  const garlic = line({ quantity: '5', unit: 'clove', name: 'garlic', rawText: '5 clove garlic' })
  expect(showIngredient(garlic, 0.5, 'metric')).toMatchObject({ text: '3 clove garlic', roundedFrom: '2 1/2' })
})

test('a fractional counted amount keeps kitchen fractions', () => {
  const onion = line({ quantity: '0.5', name: 'yellow onion', rawText: '1/2 yellow onion' })
  expect(showIngredient(onion, 1.5, 'original')).toMatchObject({ text: '3/4 yellow onion', roundedFrom: null })
})

test('units with no conversion keep their unit (REQ-1.16)', () => {
  const pinch = line({ quantity: '1', unit: 'pinch', name: 'saffron', rawText: '1 pinch saffron' })
  expect(showIngredient(pinch, 2, 'metric').text).toBe('2 pinch saffron')
  expect(showIngredient(pinch, 1, 'metric').changed).toBe(false)
})

// --- Temperatures (REQ-1.16) ---------------------------------------------------------

test('oven temperatures are converted in the steps', () => {
  expect(convertTemperatures('Heat the oven to 350°F.', 'metric')).toBe('Heat the oven to 175°C.')
  expect(convertTemperatures('Heat the oven to 200°C.', 'us')).toBe('Heat the oven to 400°F.')
  expect(convertTemperatures('Bake at 425 °F for 20 minutes.', 'metric')).toBe('Bake at 220°C for 20 minutes.')
  expect(convertTemperatures('Heat the oven to 350°F.', 'us')).toBe('Heat the oven to 350°F.')
  expect(convertTemperatures('Heat the oven to 350°F.', 'original')).toBe('Heat the oven to 350°F.')
})

test('a step that gives both scales keeps only the chosen one', () => {
  const step = 'Heat the oven to 400°F (200°C) and line a baking sheet.'
  expect(convertTemperatures(step, 'metric')).toBe('Heat the oven to 200°C and line a baking sheet.')
  expect(convertTemperatures(step, 'us')).toBe('Heat the oven to 400°F and line a baking sheet.')
  expect(convertTemperatures(step, 'original')).toBe(step)
})

test('cooking temperatures below oven heat are kept to the degree', () => {
  expect(convertTemperatures('until it reaches 160°F.', 'metric')).toBe('until it reaches 71°C.')
  expect(convertTemperatures('until it reaches 75°C.', 'us')).toBe('until it reaches 167°F.')
})

test('numbers that are not temperatures are left alone', () => {
  const step = 'Bake in a 9 by 13-inch dish for 25 minutes, then cool for 10.'
  expect(convertTemperatures(step, 'metric')).toBe(step)
})

// --- The servings control ------------------------------------------------------------

test('servings are whole numbers from 1 to 1000', () => {
  expect(parseScale('8', 4)).toEqual({ factor: 2, servings: 8 })
  expect(parseScale(' 2 ', 4)).toEqual({ factor: 0.5, servings: 2 })
  for (const bad of ['0', '1001', '2.5', '-1', 'two', '']) expect(parseScale(bad, 4)).toBeNull()
})

test('a recipe without servings is scaled by batches', () => {
  for (const b of BATCHES) expect(parseScale(String(b), null)).toEqual({ factor: b, servings: null })
  expect(parseScale('5', null)).toBeNull()
  expect(parseScale('', null)).toBeNull()
})

// --- A whole recipe --------------------------------------------------------------------

function recipe(): RecipeView {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    kind: 'catalog',
    title: 'Roast Vegetables',
    description: null,
    cuisine: null,
    servings: 4,
    prepMinutes: 10,
    cookMinutes: 30,
    tags: [],
    notes: null,
    source: { site: 'Forkful Team', url: 'forkful-team:roast-vegetables' },
    ingredients: [
      line({ position: 1, quantity: '2', unit: 'lb', name: 'carrots', rawText: '2 lb carrots' }),
      line({ position: 2, quantity: '2', unit: 'tbsp', name: 'olive oil', rawText: '2 tbsp olive oil' }),
      line({ position: 3, name: 'salt', note: 'to taste', rawText: 'salt, to taste' }),
    ],
    steps: ['Heat the oven to 425°F (220°C).', 'Roast for 30 minutes.'],
    modified: false,
    copyOf: null,
    photo: null,
  }
}

test('showing a recipe as stored changes nothing', () => {
  const r = recipe()
  const shown = showRecipe(r, noScaling(4), 'original')
  expect(shown.changed).toBe(false)
  expect(shown.ingredients.map((i) => i.text)).toEqual(r.ingredients.map((i) => i.rawText))
  expect(shown.steps).toEqual(r.steps)
})

test('a scaled, converted recipe changes the amounts and steps, not the stored recipe (REQ-1.11, REQ-1.15)', () => {
  const r = recipe()
  const before = structuredClone(r)
  const shown = showRecipe(r, { factor: 2, servings: 8 }, 'metric')
  expect(shown.changed).toBe(true)
  expect(shown.servings).toBe(8)
  expect(shown.ingredients.map((i) => i.text)).toEqual(['1.81 kg carrots', '59 ml olive oil', 'salt, to taste'])
  expect(shown.steps[0]).toBe('Heat the oven to 220°C.')
  expect(r).toEqual(before)
})

test('changing only the unit system counts as a change when it changes something', () => {
  expect(showRecipe(recipe(), noScaling(4), 'us').changed).toBe(true) // the step's "(220°C)" goes
  const plain = { ...recipe(), steps: ['Roast for 30 minutes.'] }
  expect(showRecipe(plain, noScaling(4), 'us').changed).toBe(false)
})

test('the version to keep has the shown amounts, servings, and steps (REQ-1.14)', () => {
  const r = recipe()
  const kept = scaledVersion(r, { factor: 0.5, servings: 2 }, 'original')
  expect(kept.servings).toBe(2)
  expect(kept.ingredients[0]).toMatchObject({ quantity: '1', unit: 'lb', name: 'carrots', rawText: '1 lb carrots' })
  expect(kept.ingredients[1]).toMatchObject({ quantity: '1', unit: 'tbsp', rawText: '1 tbsp olive oil' })
  expect(kept.ingredients[2]).toBe(r.ingredients[2]) // unchanged lines are kept exactly
  expect(kept.steps).toEqual(r.steps)
  expect(kept.title).toBe(r.title)
})
