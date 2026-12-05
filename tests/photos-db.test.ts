/** @jest-environment node */
// Recipe photos in the database (REQ-1.9, REQ-2.8, REQ-3.7, REQ-3.8, REQ-5.5, REQ-10.7).
// Only the URLs are tested here; nothing is uploaded to Vercel Blob.
//
// Uses the Neon "test" branch as forkful_app; skipped when DATABASE_URL_TEST
// isn't set (see README → Testing). Creates users named phototest_… and deletes
// them at the end.

import { randomBytes, randomUUID } from 'node:crypto'
import { appDb } from '../src/lib/db'
import {
  createPrivateRecipe,
  deleteRecipesAndListPhotos,
  getLibrary,
  getOwnRecipe,
  parseLibraryQuery,
  saveCopy,
  updateOwnRecipeAndPhoto,
} from '../src/lib/library'
import type { RecipePhoto } from '../src/lib/photos/rules'
import { inputFromRecipe, type RecipeInput } from '../src/lib/recipes/form'
import type { RecipeView } from '../src/lib/recipes/view'

const TEST_URL = process.env.DATABASE_URL_TEST
if (TEST_URL) {
  const real = process.env.DATABASE_URL_APP
  if (real && new URL(real).host === new URL(TEST_URL).host) {
    throw new Error('DATABASE_URL_TEST has the same host as DATABASE_URL_APP. Use the Neon test branch.')
  }
  process.env.DATABASE_URL_APP = TEST_URL // read by appDb() when it first connects
}

const PREFIX = 'phototest_'
const HOST = 'https://store.blob.test' // made up; nothing is fetched

async function makeUser(label: string): Promise<string> {
  const suffix = randomBytes(4).toString('hex')
  const [row] = await appDb()`
    insert into app.users (username, email, password_hash, is_verified, age_confirmed_at)
    values (${PREFIX + label + '_' + suffix}, ${`${PREFIX}${label}-${suffix}@example.test`}, 'not-a-real-hash', true, now())
    returning user_id`
  return row.user_id
}

function ownPhoto(userId: string): RecipePhoto {
  const name = randomUUID()
  return { url: `${HOST}/recipes/${userId}/${name}.webp`, thumbUrl: `${HOST}/recipes/${userId}/${name}-thumb.webp` }
}

const CATALOG_PHOTO: RecipePhoto = { url: `${HOST}/catalog/pancakes.webp`, thumbUrl: `${HOST}/catalog/pancakes-thumb.webp` }

function privateRecipe(): RecipeInput {
  return {
    title: 'Photo Soup',
    description: null,
    cuisine: null,
    servings: 2,
    prepMinutes: null,
    cookMinutes: null,
    notes: null,
    tags: [],
    ingredients: [{ quantity: 1, quantityMax: null, unit: 'cup', name: 'broth', note: null }],
    steps: ['Heat it.'],
  }
}

function catalogRecipe(): RecipeView {
  return {
    id: randomUUID(),
    kind: 'catalog',
    title: 'Photo Pancakes',
    description: null,
    cuisine: 'American',
    servings: 4,
    prepMinutes: 10,
    cookMinutes: 15,
    tags: [],
    notes: null,
    source: { site: 'Forkful Team', url: 'forkful-team:photo-test' },
    ingredients: [{ position: 1, quantity: '1', quantityMax: null, unit: 'cup', name: 'flour', note: null, rawText: '1 cup flour' }],
    steps: ['Mix and cook.'],
    modified: false,
    copyOf: null,
    photo: CATALOG_PHOTO,
  }
}

;(TEST_URL ? describe : describe.skip)('Recipe photos in the database (needs DATABASE_URL_TEST)', () => {
  let cook: string
  let stranger: string

  beforeAll(async () => {
    await appDb()`delete from app.users where left(username, ${PREFIX.length}) = ${PREFIX}`
    cook = await makeUser('cook')
    stranger = await makeUser('stranger')
  })

  afterAll(async () => {
    await appDb()`delete from app.users where left(username, ${PREFIX.length}) = ${PREFIX}`
  })

  test('a new private recipe keeps its photo, and the Library lists its thumbnail (REQ-3.7, REQ-10.7)', async () => {
    const photo = ownPhoto(cook)
    const id = await createPrivateRecipe(cook, privateRecipe(), photo)
    expect((await getOwnRecipe(cook, id))!.photo).toEqual(photo)

    const noPhoto = await createPrivateRecipe(cook, privateRecipe())
    expect((await getOwnRecipe(cook, noPhoto))!.photo).toBeNull()

    const items = (await getLibrary(cook, parseLibraryQuery({}))).items
    expect(items.find((i) => i.recipeId === id)!.thumbUrl).toBe(photo.thumbUrl)
    expect(items.find((i) => i.recipeId === noPhoto)!.thumbUrl).toBeNull() // shown as a placeholder
  })

  test('a saved copy shows the catalog photo, which is never listed for deleting (REQ-2.8)', async () => {
    const id = await saveCopy(cook, catalogRecipe())
    expect((await getOwnRecipe(cook, id))!.photo).toEqual(CATALOG_PHOTO)
    await expect(deleteRecipesAndListPhotos(cook, [id])).resolves.toEqual({ count: 1, photoUrls: [] })
  })

  test('replacing the catalog photo on a copy keeps the catalog’s file; replacing again frees the old one (REQ-2.8, REQ-3.8)', async () => {
    const id = await saveCopy(cook, catalogRecipe())
    const input = inputFromRecipe((await getOwnRecipe(cook, id))!)

    const first = ownPhoto(cook)
    await expect(updateOwnRecipeAndPhoto(cook, id, input, { action: 'replace', photo: first })).resolves.toEqual({
      saved: true,
      unusedPhotoUrls: [], // the catalog's photo isn't the user's to delete
    })
    const copy = (await getOwnRecipe(cook, id))!
    expect(copy.photo).toEqual(first)
    expect(copy.modified).toBe(false) // a new photo alone doesn't make a copy "Modified"

    const second = ownPhoto(cook)
    await expect(updateOwnRecipeAndPhoto(cook, id, input, { action: 'replace', photo: second })).resolves.toEqual({
      saved: true,
      unusedPhotoUrls: [first.url, first.thumbUrl],
    })
  })

  test('keeping leaves the photo alone; removing frees it (REQ-3.8)', async () => {
    const photo = ownPhoto(cook)
    const id = await createPrivateRecipe(cook, privateRecipe(), photo)
    const input = privateRecipe()

    await expect(updateOwnRecipeAndPhoto(cook, id, input, { action: 'keep' })).resolves.toEqual({ saved: true, unusedPhotoUrls: [] })
    expect((await getOwnRecipe(cook, id))!.photo).toEqual(photo)

    await expect(updateOwnRecipeAndPhoto(cook, id, input, { action: 'remove' })).resolves.toEqual({
      saved: true,
      unusedPhotoUrls: [photo.url, photo.thumbUrl],
    })
    expect((await getOwnRecipe(cook, id))!.photo).toBeNull()
  })

  test('deleting recipes lists their own photo files (REQ-5.5)', async () => {
    const a = ownPhoto(cook)
    const b = ownPhoto(cook)
    const ids = [await createPrivateRecipe(cook, privateRecipe(), a), await createPrivateRecipe(cook, privateRecipe(), b)]
    const result = await deleteRecipesAndListPhotos(cook, ids)
    expect(result.count).toBe(2)
    expect(result.photoUrls.sort()).toEqual([a.url, a.thumbUrl, b.url, b.thumbUrl].sort())
  })

  test('another user can’t change or delete a photo, and learns nothing about it', async () => {
    const photo = ownPhoto(cook)
    const id = await createPrivateRecipe(cook, privateRecipe(), photo)
    await expect(updateOwnRecipeAndPhoto(stranger, id, privateRecipe(), { action: 'remove' })).resolves.toEqual({
      saved: false,
      unusedPhotoUrls: [],
    })
    await expect(deleteRecipesAndListPhotos(stranger, [id])).resolves.toEqual({ count: 0, photoUrls: [] })
    expect((await getOwnRecipe(cook, id))!.photo).toEqual(photo)
  })
})
