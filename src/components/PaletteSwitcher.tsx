'use client'
// Footer control for choosing the site palette. The choice is kept in this browser only
// (localStorage); the script in layout.tsx applies it before the page paints.
import { useId, useSyncExternalStore } from 'react'
import {
  DEFAULT_PALETTE,
  PALETTE_EVENT,
  PALETTE_STORAGE_KEY,
  PALETTES,
  isPaletteId,
  paletteOrDefault,
  type PaletteId,
} from '@/lib/palette'

function readPalette(): PaletteId {
  return paletteOrDefault(document.documentElement.dataset.palette)
}

function subscribe(onChange: () => void) {
  // Another tab changed the palette: apply it here too.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== PALETTE_STORAGE_KEY) return
    document.documentElement.dataset.palette = paletteOrDefault(e.newValue)
    onChange()
  }
  window.addEventListener(PALETTE_EVENT, onChange)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(PALETTE_EVENT, onChange)
    window.removeEventListener('storage', onStorage)
  }
}

export function PaletteSwitcher() {
  const id = useId()
  const palette = useSyncExternalStore(subscribe, readPalette, () => DEFAULT_PALETTE)

  function choose(value: string) {
    if (!isPaletteId(value)) return
    document.documentElement.dataset.palette = value
    try {
      localStorage.setItem(PALETTE_STORAGE_KEY, value)
    } catch {
      // Storage blocked: the palette still applies until the page is reloaded.
    }
    window.dispatchEvent(new Event(PALETTE_EVENT))
  }

  return (
    <div className="palette-switcher">
      <span className="palette-dots" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </span>
      <label htmlFor={id}>Colors</label>
      <select id={id} value={palette} onChange={(e) => choose(e.target.value)}>
        {PALETTES.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </div>
  )
}
