/** @jest-environment node */
// Import by URL, the parts that need no network or database: checking the
// address, robots.txt rules, and reading schema.org Recipe markup
// (REQ-12.2, REQ-12.6–12.8, BR-3).
import { extractRecipeJsonLd, decodeEntities, instructionSteps, isoMinutes, metaContent, pageForbidsReuse, toImportedRecipe, yieldServings } from '../src/lib/import/recipe'
import { isAllowedByRobots } from '../src/lib/import/robots'
import { checkImportUrl, isPrivateAddress, isPublicHostname, siteNameFor } from '../src/lib/import/url'

// A made-up site name for addresses; nothing here is fetched.
const SITE = 'https://forkful-import-test.net'

// --- The address (REQ-12.2) ------------------------------------------------------------------

describe('checking the address', () => {
  test('tidies a good address into the stored form', () => {
    expect(checkImportUrl(`  ${SITE}/Recipes/soup?id=3&utm_source=news&fbclid=x#reviews `)).toEqual({
      ok: true,
      url: `${SITE}/Recipes/soup?id=3`,
      host: 'forkful-import-test.net',
    })
    expect(checkImportUrl('HTTP://Forkful-Import-Test.NET/a')).toMatchObject({ ok: true, url: 'http://forkful-import-test.net/a' })
  })

  test.each([
    ['', 'empty'],
    ['soup recipe', 'isn’t a web address'],
    ['ftp://forkful-import-test.net/soup', 'http and https'],
    ['javascript:alert(1)', 'http and https'],
    ['https://user:secret@forkful-import-test.net/soup', 'user name or password'],
    ['http://localhost:3000/recipe', 'private or local'],
    ['http://127.0.0.1/recipe', 'private or local'],
    ['http://169.254.169.254/latest/meta-data', 'private or local'],
    ['http://[::1]/recipe', 'private or local'],
    ['http://intranet/recipe', 'private or local'],
    [`${SITE}/${'a'.repeat(2001)}`, 'too long'],
  ])('refuses %p (%s)', (input, why) => {
    const result = checkImportUrl(input)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain(why)
  })

  test('private and special addresses are recognized', () => {
    for (const a of ['10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
      expect(isPrivateAddress(a)).toBe(true)
    }
    for (const a of ['203.0.113.10', '172.32.0.1', '8.8.8.8', '2606:4700::1111']) expect(isPrivateAddress(a)).toBe(false)
    expect(isPublicHostname('recipes.example')).toBe(false)
    expect(isPublicHostname('forkful-import-test.net')).toBe(true)
  })

  test('the source site is the page’s own name, or its host without www', () => {
    expect(siteNameFor('www.forkful-import-test.net')).toBe('forkful-import-test.net')
    expect(siteNameFor('www.forkful-import-test.net', ' Test Kitchen ')).toBe('Test Kitchen')
  })
})

// --- robots.txt (BR-3) ---------------------------------------------------------------------------

describe('robots.txt', () => {
  const robots = `
# Most bots
User-agent: *
Disallow: /private/
Disallow: /*.pdf$
Allow: /private/recipes/

User-agent: SomeOtherBot
Disallow: /
`
  test.each([
    ['/recipes/soup', true],
    ['/private/notes', false],
    ['/private/recipes/soup', true], // the longer Allow wins
    ['/menu.pdf', false],
    ['/menu.pdf?download=1', true], // "$" anchors the end
    ['/', true],
  ])('the * group: %s → %p', (path, allowed) => {
    expect(isAllowedByRobots(robots, path)).toBe(allowed)
  })

  test('a group naming our bot replaces the * group', () => {
    const own = 'User-agent: *\nDisallow:\n\nUser-agent: forkfulbot\nDisallow: /recipes/\n'
    expect(isAllowedByRobots(own, '/recipes/soup')).toBe(false)
    expect(isAllowedByRobots(own, '/blog/')).toBe(true)
  })

  test('“Disallow: /” for everyone blocks everything; an empty file allows everything', () => {
    expect(isAllowedByRobots('User-agent: *\nDisallow: /', '/recipes/soup')).toBe(false)
    expect(isAllowedByRobots('', '/recipes/soup')).toBe(true)
    expect(isAllowedByRobots('User-agent: *\nDisallow:', '/anything')).toBe(true)
  })

  test('several user-agent lines share one group', () => {
    const shared = 'User-agent: Googlebot\nUser-agent: ForkfulBot\nDisallow: /secret\n'
    expect(isAllowedByRobots(shared, '/secret/soup')).toBe(false)
  })
})

// --- Reading the recipe (REQ-12.6–12.8) -------------------------------------------------------------

function page(jsonLd: unknown, head = ''): string {
  return `<!doctype html><html><head>${head}<script type="application/ld+json">${JSON.stringify(jsonLd)}</script></head><body><h1>Hi</h1></body></html>`
}

const RECIPE = {
  '@context': 'https://schema.org',
  '@type': 'Recipe',
  name: 'Tomato &amp; Basil Soup',
  description: '<p>Bright and <b>quick</b>.</p>',
  image: 'https://forkful-import-test.net/soup.jpg',
  recipeCuisine: ['Italian'],
  recipeYield: ['4', '4 servings'],
  prepTime: 'PT15M',
  cookTime: 'PT1H5M',
  recipeCategory: 'Soup',
  keywords: 'easy, vegetarian, Soup',
  recipeIngredient: ['2 tbsp olive oil', '1 1/2 lb tomatoes, chopped', '2–3 cloves garlic', 'Salt, to taste', '½ cup fresh basil', 'a generous splash of cream'],
  recipeInstructions: [
    { '@type': 'HowToSection', name: 'Soup', itemListElement: [{ '@type': 'HowToStep', text: 'Warm the oil.' }, { '@type': 'HowToStep', text: 'Add tomatoes &amp; garlic; simmer 20 minutes.' }] },
    { '@type': 'HowToStep', text: 'Blend, then stir in basil.' },
  ],
}

describe('finding the Recipe markup', () => {
  test.each([
    ['at the top level', RECIPE],
    ['in a list', [{ '@type': 'WebPage' }, RECIPE]],
    ['in @graph', { '@context': 'https://schema.org', '@graph': [{ '@type': 'Organization' }, RECIPE] }],
    ['with a list of types', { ...RECIPE, '@type': ['Recipe', 'NewsArticle'] }],
  ])('finds it %s', (_where, data) => {
    expect(extractRecipeJsonLd(page(data))?.name).toBe('Tomato &amp; Basil Soup')
  })

  test('skips a broken block and finds a good one after it', () => {
    const html = `<script type="application/ld+json">{ not json</script>${page(RECIPE)}`
    expect(extractRecipeJsonLd(html)).not.toBeNull()
  })

  test('a page with no Recipe markup isn’t a recipe page (REQ-12.6)', () => {
    expect(extractRecipeJsonLd(page({ '@type': 'Article', name: 'Ten soups' }))).toBeNull()
    expect(extractRecipeJsonLd('<html><body>Just text</body></html>')).toBeNull()
  })

  test('reads <meta> values and the “noai” signal (BR-3)', () => {
    const head = '<meta property="og:site_name" content="Test Kitchen"><meta name="robots" content="index, noai">'
    expect(metaContent(page(RECIPE, head), 'og:site_name')).toBe('Test Kitchen')
    expect(pageForbidsReuse(page(RECIPE, head), null)).toBe(true)
    expect(pageForbidsReuse(page(RECIPE), 'noimageai')).toBe(false)
    expect(pageForbidsReuse(page(RECIPE), 'noai, noimageai')).toBe(true)
  })
})

describe('turning it into a Forkful recipe', () => {
  const result = toImportedRecipe(RECIPE, `${SITE}/soup`, 'Test Kitchen')
  const recipe = result.ok ? result.recipe : null

  test('copies the text fields, decoded and tidied', () => {
    expect(recipe?.input).toMatchObject({
      title: 'Tomato & Basil Soup',
      description: 'Bright and quick.',
      cuisine: 'Italian',
      servings: 4,
      prepMinutes: 15,
      cookMinutes: 65,
      notes: null,
      tags: ['soup', 'easy', 'vegetarian'],
    })
    expect(recipe).toMatchObject({ sourceSite: 'Test Kitchen', sourceUrl: `${SITE}/soup`, hadPhoto: true })
  })

  test('flattens sections and steps (HowToSection, HowToStep)', () => {
    expect(recipe?.input.steps).toEqual(['Warm the oil.', 'Add tomatoes & garlic; simmer 20 minutes.', 'Blend, then stir in basil.'])
  })

  test('splits ingredient lines as in REQ-4.13, keeping the rest as written (REQ-12.8)', () => {
    expect(recipe?.input.ingredients).toEqual([
      { quantity: 2, quantityMax: null, unit: 'tbsp', name: 'olive oil', note: null },
      { quantity: 1.5, quantityMax: null, unit: 'lb', name: 'tomatoes', note: 'chopped' },
      { quantity: 2, quantityMax: 3, unit: 'clove', name: 'garlic', note: null },
      { quantity: null, quantityMax: null, unit: null, name: 'Salt', note: 'to taste' },
      { quantity: 0.5, quantityMax: null, unit: 'cup', name: 'fresh basil', note: null },
      { quantity: null, quantityMax: null, unit: null, name: 'a generous splash of cream', note: null },
    ])
    expect(recipe?.ingredientLines).toHaveLength(6)
    expect(recipe?.unsplit).toBe(0) // every line had words to keep
  })

  test('no photo is taken from the page (REQ-12.7)', () => {
    expect(JSON.stringify(recipe?.input)).not.toContain('soup.jpg')
  })

  test('a recipe without a title, ingredients, or steps is refused with the reason', () => {
    const bare = toImportedRecipe({ '@type': 'Recipe', name: 'Mystery' }, `${SITE}/x`, 'X')
    expect(bare.ok).toBe(false)
    if (!bare.ok) expect(bare.error).toMatch(/no ingredients or steps/)
  })
})

describe('the small readers', () => {
  test.each([
    ['PT15M', 15],
    ['PT1H30M', 90],
    ['P0DT2H', 120],
    ['PT90S', 2],
    ['P1D', 1440],
    ['PT', null],
    ['15 minutes', null],
    [30, null],
  ])('isoMinutes(%p) is %p', (value, minutes) => {
    expect(isoMinutes(value)).toBe(minutes)
  })

  test.each([
    [6, 6],
    ['Serves 4', 4],
    ['12 cookies', 12],
    [['8', '8 servings'], 8],
    ['a few', null],
    ['0', null],
  ])('yieldServings(%p) is %p', (value, servings) => {
    expect(yieldServings(value)).toBe(servings)
  })

  test('steps written as one block are split on lines or numbers', () => {
    expect(instructionSteps('1. Mix the flour. 2. Add the eggs. 3. Bake.')).toEqual(['Mix the flour.', 'Add the eggs.', 'Bake.'])
    expect(instructionSteps('<p>Mix.</p><p>Bake at 350°F.</p>')).toEqual(['Mix.', 'Bake at 350°F.'])
    expect(instructionSteps(['Mix.', { text: 'Bake.' }, { name: 'Serve.' }])).toEqual(['Mix.', 'Bake.', 'Serve.'])
  })

  test('HTML character references are decoded', () => {
    expect(decodeEntities('Mac &amp; cheese &#8211; &#x27;best&#x27; &frac12; cup &bogus;')).toBe('Mac & cheese – \'best\' ½ cup &bogus;')
  })
})
