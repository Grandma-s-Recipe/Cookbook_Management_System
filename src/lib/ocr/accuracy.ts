// OCR character accuracy (NFR-20): how much of the expected text came out right.
// Used by tests/ocr-accuracy.test.ts on our printed test pages.

/** Compare text, not layout: line breaks and runs of spaces count as one space. */
export function normalizeForAccuracy(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim()
}

/** Levenshtein distance: the fewest single-character insertions, deletions, and substitutions. */
export function editDistance(a: string, b: string): number {
  const x = Array.from(a) // by character, not UTF-16 unit, so "½" counts once
  const y = Array.from(b)
  let prev = new Uint32Array(y.length + 1).map((_, j) => j)
  let cur = new Uint32Array(y.length + 1)
  for (let i = 1; i <= x.length; i++) {
    cur[0] = i
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1))
    }
    ;[prev, cur] = [cur, prev]
  }
  return prev[y.length]
}

/**
 * Character accuracy of OCR output against the expected text: 1 minus the edit
 * distance divided by the expected length (1 = perfect, 0.9 = NFR-20's bar).
 */
export function characterAccuracy(ocr: string, expected: string): number {
  const want = normalizeForAccuracy(expected)
  if (!want) return ocr.trim() ? 0 : 1
  const got = normalizeForAccuracy(ocr)
  return Math.max(0, 1 - editDistance(got, want) / Array.from(want).length)
}
