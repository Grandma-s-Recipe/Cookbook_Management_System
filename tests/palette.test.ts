/** @jest-environment node */
// Site palettes (Final: site style): names, the saved choice, and the no-flash script in <head>.

import {
  DEFAULT_PALETTE,
  PALETTE_STORAGE_KEY,
  PALETTES,
  isPaletteId,
  paletteOrDefault,
  paletteScript,
} from '../src/lib/palette'

/** Runs the <head> script with a fake document and storage; returns the palette it set. */
function runScript(storage: { getItem(key: string): string | null }): string | undefined {
  const document = { documentElement: { dataset: {} as Record<string, string> } }
  new Function('document', 'localStorage', paletteScript())(document, storage)
  return document.documentElement.dataset.palette
}

describe('palettes', () => {
  test('three palettes with unique ids, default first', () => {
    const ids = PALETTES.map((p) => p.id)
    expect(ids).toEqual(['bouquet', 'silver', 'kitchen'])
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids[0]).toBe(DEFAULT_PALETTE)
  })

  test('isPaletteId accepts only known ids', () => {
    expect(isPaletteId('silver')).toBe(true)
    expect(isPaletteId('Silver')).toBe(false)
    expect(isPaletteId('')).toBe(false)
    expect(isPaletteId(null)).toBe(false)
    expect(isPaletteId(3)).toBe(false)
  })

  test('paletteOrDefault falls back to the default', () => {
    expect(paletteOrDefault('kitchen')).toBe('kitchen')
    expect(paletteOrDefault('neon')).toBe(DEFAULT_PALETTE)
    expect(paletteOrDefault(undefined)).toBe(DEFAULT_PALETTE)
  })
})

describe('palette script for <head>', () => {
  test('applies a saved palette', () => {
    const seen: string[] = []
    const palette = runScript({ getItem: (key) => (seen.push(key), 'kitchen') })
    expect(palette).toBe('kitchen')
    expect(seen).toEqual([PALETTE_STORAGE_KEY])
  })

  test('uses the default when nothing is saved', () => {
    expect(runScript({ getItem: () => null })).toBe(DEFAULT_PALETTE)
  })

  test('ignores an unknown saved value', () => {
    expect(runScript({ getItem: () => '"><script>' })).toBe(DEFAULT_PALETTE)
  })

  test('uses the default when storage is blocked', () => {
    const blocked = {
      getItem(): string | null {
        throw new Error('SecurityError')
      },
    }
    expect(runScript(blocked)).toBe(DEFAULT_PALETTE)
  })

  test('contains no closing script tag', () => {
    expect(paletteScript()).not.toMatch(/<\/script/i)
  })
})
