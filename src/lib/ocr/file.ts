// Checking a scan before OCR runs (REQ-4.1, REQ-4.5, NFR-16). Pure, so it's
// tested on its own; the scan page reads the first bytes and passes them in.

export const MAX_SCAN_BYTES = 10 * 1024 * 1024 // 10 MB
export const MAX_PDF_PAGES = 5 // REQ-4.9
export const SCAN_ACCEPT = 'image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf'

export type ScanKind = 'jpg' | 'png' | 'pdf'

const ALLOWED = 'Choose a JPG, PNG, or PDF file up to 10 MB.'

/** What the file really is, from its first bytes, whatever its name says (NFR-16). */
export function sniffScanKind(firstBytes: Uint8Array): ScanKind | null {
  const b = firstBytes
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'png'
  if (b.length >= 5 && [0x25, 0x50, 0x44, 0x46, 0x2d].every((v, i) => b[i] === v)) return 'pdf' // "%PDF-"
  return null
}

/**
 * Check a chosen file before any OCR (REQ-4.5): type by content, and size.
 * Errors say the problem, the cause, and what to do (NFR-24).
 */
export function checkScanFile(size: number, firstBytes: Uint8Array): { kind: ScanKind } | { error: string } {
  if (size === 0) return { error: `This file can’t be scanned because it’s empty. ${ALLOWED}` }
  if (size > MAX_SCAN_BYTES) {
    const mb = (size / (1024 * 1024)).toFixed(1)
    return { error: `This file can’t be scanned because it’s ${mb} MB, over the 10 MB limit. ${ALLOWED} You can scan at 300 DPI or save it smaller.` }
  }
  const kind = sniffScanKind(firstBytes)
  if (!kind) return { error: `This file can’t be scanned because it isn’t a JPG, PNG, or PDF (whatever its name says). ${ALLOWED}` }
  return { kind }
}
