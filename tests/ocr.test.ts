/** @jest-environment node */
// Scanned recipes: the file check, the accuracy measure, and splitting OCR text
// into the recipe form (REQ-4.5, REQ-4.6, REQ-4.13, NFR-16, NFR-20).
// The page text comes from tests/fixtures/ocr/: recipe-N.txt is exactly what's
// printed on our test pages, and tesseract-output-N.txt is what Tesseract read
// from blurred, tilted scans of them, misreads and all.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { characterAccuracy, editDistance, normalizeForAccuracy } from '../src/lib/ocr/accuracy'
import { checkScanFile, MAX_SCAN_BYTES, sniffScanKind } from '../src/lib/ocr/file'
import { cleanLine, draftFromScan, parseIngredientLine, splitRecipeText } from '../src/lib/ocr/parse'

const FIXTURES = path.join(__dirname, 'fixtures', 'ocr')
const fixture = (name: string) => readFileSync(path.join(FIXTURES, name), 'utf8')

type SeedRecipe = {
  title: string
  servings: number | null
  prep_minutes: number | null
  cook_minutes: number | null
  ingredients: { quantity: number | null; unit: string | null; name: string; note: string | null }[]
  steps: string[]
}
const seed: SeedRecipe[] = JSON.parse(readFileSync(path.join(__dirname, '..', 'db', 'seed.json'), 'utf8')).recipes
const seedRecipe = (title: string) => seed.find((r) => r.title === title)!

// The five printed test pages, in order.
const PAGES = ['Classic Pancakes', 'Chocolate Chip Cookies', 'Chicken Fried Rice', 'Simple Crêpes', 'Chicken and Sausage Jambalaya']

// --- Checking the file (REQ-4.5, NFR-16) -------------------------------------------

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PDF = new TextEncoder().encode('%PDF-1.7')
const GIF = new TextEncoder().encode('GIF89a..')

test('the file type is read from its content, not its name (NFR-16)', () => {
  expect(sniffScanKind(JPG)).toBe('jpg')
  expect(sniffScanKind(PNG)).toBe('png')
  expect(sniffScanKind(PDF)).toBe('pdf')
  expect(sniffScanKind(GIF)).toBeNull()
  expect(sniffScanKind(new Uint8Array([0xff]))).toBeNull()
})

test('only JPG, PNG, and PDF up to 10 MB are accepted, before OCR (REQ-4.1, REQ-4.5)', () => {
  expect(checkScanFile(2_000_000, JPG)).toEqual({ kind: 'jpg' })
  expect(checkScanFile(MAX_SCAN_BYTES, PDF)).toEqual({ kind: 'pdf' })
  const tooBig = checkScanFile(MAX_SCAN_BYTES + 1, PNG)
  expect('error' in tooBig && tooBig.error).toMatch(/10 MB/)
  const gif = checkScanFile(1000, GIF)
  expect('error' in gif && gif.error).toMatch(/JPG, PNG, or PDF/)
  expect('error' in checkScanFile(0, JPG)).toBe(true)
})

// --- The accuracy measure (NFR-20) -------------------------------------------------

test('character accuracy compares text, not layout', () => {
  expect(editDistance('kitten', 'sitting')).toBe(3)
  expect(editDistance('½ cup', '1/2 cup')).toBe(3) // "½" counts as one character
  expect(normalizeForAccuracy(' 2 cups\n\n flour ')).toBe('2 cups flour')
  expect(characterAccuracy('2 cups\nflour', '2 cups flour')).toBe(1)
  expect(characterAccuracy('2 cups fluor', '2 cups flour')).toBeCloseTo(1 - 2 / 12)
  expect(characterAccuracy('', 'flour')).toBe(0)
})

test('the saved Tesseract output of our test pages is over 90% accurate (NFR-20)', () => {
  for (let n = 1; n <= PAGES.length; n++) {
    expect(characterAccuracy(fixture(`tesseract-output-${n}.txt`), fixture(`recipe-${n}.txt`))).toBeGreaterThanOrEqual(0.9)
  }
})

// --- Cleaning lines ---------------------------------------------------------------

test.each([
  ['• 2 cups flour', '2 cups flour'],
  ['¢ 1 1/2 cups flour', '1 1/2 cups flour'], // a bullet as OCR reads it
  ['e 2 tablespoons sugar', '2 tablespoons sugar'],
  ['* 1 egg', '1 egg'],
  ['2¼ cups flour', '2 1/4 cups flour'],
  ['¾ cup sugar', '3/4 cup sugar'],
  ['1⁄2 tsp salt', '1/2 tsp salt'],
  ['  lots   of   space ', 'lots of space'],
  ['eggs, beaten', 'eggs, beaten'], // a word starting with "e" is left alone
])('cleans %p', (raw, clean) => {
  expect(cleanLine(raw)).toBe(clean)
})

// --- One ingredient line (REQ-4.13) --------------------------------------------------

test.each([
  ['2 cups flour', 2, null, 'cup', 'flour', null],
  ['1 1/2 cups all-purpose flour', 1.5, null, 'cup', 'all-purpose flour', null],
  ['1½ cups milk', 1.5, null, 'cup', 'milk', null],
  ['½ tsp salt', 0.5, null, 'tsp', 'salt', null],
  ['11/2 cups milk', 1.5, null, 'cup', 'milk', null], // OCR dropped the space
  ['2-3 cloves garlic, minced', 2, 3, 'clove', 'garlic', 'minced'],
  ['2–3 cloves garlic', 2, 3, 'clove', 'garlic', null],
  ['1 to 2 tbsp honey', 1, 2, 'tbsp', 'honey', null],
  ['3 T butter, melted', 3, null, 'tbsp', 'butter', 'melted'],
  ['1 t vanilla', 1, null, 'tsp', 'vanilla', null],
  ['2 Tbsp. olive oil', 2, null, 'tbsp', 'olive oil', null],
  ['8 fl. oz. cream', 8, null, 'fl oz', 'cream', null],
  ['12 oz smoked sausage, sliced', 12, null, 'oz', 'smoked sausage', 'sliced'],
  ['1 lb ground beef', 1, null, 'lb', 'ground beef', null],
  ['500 g pasta', 500, null, 'g', 'pasta', null],
  ['250 ml stock', 250, null, 'ml', 'stock', null],
  ['1.5 kg potatoes', 1.5, null, 'kg', 'potatoes', null],
  ['1 (15 oz) can black beans, drained', 1, null, 'can', 'black beans', '15 oz, drained'],
  ['1 can (14.5 oz) diced tomatoes', 1, null, 'can', 'diced tomatoes', '14.5 oz'],
  ['2 cups of chicken broth', 2, null, 'cup', 'chicken broth', null],
  ['2 large eggs', 2, null, null, 'large eggs', null],
  ['3 green onions, sliced', 3, null, null, 'green onions', 'sliced'],
  ['1 pinch salt', 1, null, 'pinch', 'salt', null],
  ['l cup sugar', 1, null, 'cup', 'sugar', null], // "1" misread as "l"
  ['Salt and pepper, to taste', null, null, null, 'Salt and pepper', 'to taste'],
  ['Fresh basil (optional)', null, null, null, 'Fresh basil', 'optional'],
])('splits %p (REQ-4.13)', (line, quantity, quantityMax, unit, name, note) => {
  expect(parseIngredientLine(line)).toEqual({ quantity, quantityMax, unit, name, note })
})

test.each(['', '---', '2 1/2', '2¥%'])('keeps %p as plain text when it cannot be split (REQ-4.13)', (line) => {
  expect(parseIngredientLine(line)).toBeNull()
})

test('a single letter is only a unit when something follows it', () => {
  expect(parseIngredientLine('2 c flour')).toMatchObject({ unit: 'cup', name: 'flour' })
  expect(parseIngredientLine('1 lemon')).toMatchObject({ unit: null, name: 'lemon' })
  expect(parseIngredientLine('4 large carrots')).toMatchObject({ unit: null, name: 'large carrots' })
})

// --- The whole page (REQ-4.6) -------------------------------------------------------------

test.each(PAGES.map((title, i) => [i + 1, title] as const))(
  'printed test page %p (%s) splits into exactly the seed recipe',
  (n, title) => {
    const r = seedRecipe(title)
    const scanned = splitRecipeText(fixture(`recipe-${n}.txt`))
    expect(scanned.title).toBe(title)
    expect(scanned.servings).toBe(r.servings)
    expect(scanned.prepMinutes).toBe(r.prep_minutes)
    expect(scanned.cookMinutes).toBe(r.cook_minutes)
    expect(scanned.steps).toEqual(r.steps)
    expect(scanned.ingredientLines.map(parseIngredientLine)).toEqual(
      r.ingredients.map((i) => ({ quantity: i.quantity, quantityMax: null, unit: i.unit ?? null, name: i.name, note: i.note ?? null })),
    )
  },
)

test.each(PAGES.map((title, i) => [i + 1, title] as const))(
  'real Tesseract output of page %p (%s) still splits into the right shape',
  (n, title) => {
    const r = seedRecipe(title)
    const scanned = splitRecipeText(fixture(`tesseract-output-${n}.txt`))
    expect(scanned.title.normalize('NFD').replace(/[̀-ͯ]/g, '')).toBe(title.normalize('NFD').replace(/[̀-ͯ]/g, ''))
    expect(scanned.ingredientLines).toHaveLength(r.ingredients.length)
    expect(scanned.steps).toHaveLength(r.steps.length)
    expect(scanned.servings).toBe(r.servings)
  },
)

test('a file with several recipes fills in only the first, and says how many there were', () => {
  const pancakes = seedRecipe('Classic Pancakes')
  const printed = splitRecipeText(PAGES.map((_, i) => fixture(`recipe-${i + 1}.txt`)).join('\n\n'))
  expect(printed).toMatchObject({ title: 'Classic Pancakes', recipeCount: 5, servings: pancakes.servings })
  expect(printed.ingredientLines).toHaveLength(pancakes.ingredients.length)
  expect(printed.steps).toEqual(pancakes.steps)

  const scanned = draftFromScan(PAGES.map((_, i) => fixture(`tesseract-output-${i + 1}.txt`)).join('\n\n'))
  expect(scanned.recipeCount).toBe(5)
  expect(scanned.draft.title).toBe('Classic Pancakes')
  expect(scanned.draft.steps).toHaveLength(pancakes.steps.length)
})

test('one recipe is counted as one', () => {
  expect(splitRecipeText(fixture('recipe-3.txt')).recipeCount).toBe(1)
  expect(splitRecipeText('').recipeCount).toBe(1)
})

test('misread lines are kept as plain text in the form, and counted', () => {
  const { draft, unsplit } = draftFromScan(fixture('tesseract-output-2.txt'))
  expect(unsplit).toBeGreaterThan(0) // "¼" and "¾" are often misread
  expect(draft.ingredients.find((i) => i.name === 'baking soda')).toEqual({ quantity: '1', quantityMax: '', unit: 'tsp', name: 'baking soda', note: '' })
  expect(draft.ingredients.some((i) => i.quantity === '' && /cup/.test(i.name))).toBe(true)
  expect(draft).toMatchObject({ title: 'Chocolate Chip Cookies', servings: '24', prepMinutes: '15', cookMinutes: '12' })
})

test('a page without headings is split by the shape of its lines', () => {
  const text = [
    'Garlic Toast',
    '1 baguette, sliced',
    '3 tbsp butter, softened',
    '2 cloves garlic, minced',
    'Mix the butter and garlic and spread it on the bread.',
    'Bake at 400°F for 8 minutes until golden.',
  ].join('\n')
  const scanned = splitRecipeText(text)
  expect(scanned.title).toBe('Garlic Toast')
  expect(scanned.ingredientLines).toEqual(['1 baguette, sliced', '3 tbsp butter, softened', '2 cloves garlic, minced'])
  expect(scanned.steps).toEqual(['Mix the butter and garlic and spread it on the bread.', 'Bake at 400°F for 8 minutes until golden.'])
})

test('steps wrapped over several lines are joined, and step numbers removed', () => {
  const text = ['Toast', 'Ingredients', '2 slices bread', 'Method', '1. Toast the bread until', 'golden brown.', 'Step 2: Butter it while', 'it’s hot.'].join('\n')
  expect(splitRecipeText(text).steps).toEqual(['Toast the bread until golden brown.', 'Butter it while it’s hot.'])
})

test('a step whose number OCR lost still starts a new step', () => {
  const text = ['Toast', 'Directions', '1. Toast the bread.', '. Butter it.', '3. Eat it.'].join('\n')
  expect(splitRecipeText(text).steps).toEqual(['Toast the bread.', 'Butter it.', 'Eat it.'])
})

test('servings and times are read from the top of the page, with hours', () => {
  const text = ['Pot Roast', 'Serves: 6 · Prep time: 20 minutes · Cook time: 3 hr 30 min', 'Ingredients', '3 lb beef chuck'].join('\n')
  expect(splitRecipeText(text)).toMatchObject({ title: 'Pot Roast', description: '', servings: 6, prepMinutes: 20, cookMinutes: 210 })
})

test('empty text gives an empty form, not an error', () => {
  const { draft, unsplit } = draftFromScan('')
  expect(unsplit).toBe(0)
  expect(draft.title).toBe('')
  expect(draft.ingredients).toHaveLength(1)
  expect(draft.steps).toEqual([''])
})
