// Site color palettes (Final: site style). The colors themselves live in src/app/forkful.css;
// this file only names them and remembers the visitor's choice in the browser.

export const PALETTES = [
  { id: 'bouquet', name: 'Autumn bouquet' },
  { id: 'silver', name: 'Silverware' },
  { id: 'kitchen', name: "Grandma's kitchen" },
] as const

export type PaletteId = (typeof PALETTES)[number]['id']

export const DEFAULT_PALETTE: PaletteId = 'bouquet'
export const PALETTE_STORAGE_KEY = 'forkful-palette'
/** Fired on window after the palette changes, so every switcher on the page updates. */
export const PALETTE_EVENT = 'forkful-palette'

export function isPaletteId(value: unknown): value is PaletteId {
  return typeof value === 'string' && PALETTES.some((p) => p.id === value)
}

/** The saved choice if it's a known palette, otherwise the default. */
export function paletteOrDefault(value: unknown): PaletteId {
  return isPaletteId(value) ? value : DEFAULT_PALETTE
}

/**
 * A tiny script for <head> that applies the saved palette before the page paints, so a visitor who
 * chose another palette doesn't see a flash of the default one. Storage can throw (private mode,
 * blocked cookies), in which case the default stays.
 */
export function paletteScript(): string {
  const ids = JSON.stringify(PALETTES.map((p) => p.id))
  return (
    `(function(){var p;try{p=localStorage.getItem(${JSON.stringify(PALETTE_STORAGE_KEY)})}catch(e){}` +
    `document.documentElement.dataset.palette=${ids}.indexOf(p)>=0?p:${JSON.stringify(DEFAULT_PALETTE)}})()`
  )
}
