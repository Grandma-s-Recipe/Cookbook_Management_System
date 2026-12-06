// Checking a recipe page address before anything is fetched (REQ-12.1, REQ-12.2;
// decision 32). Pure, so it's tested on its own.

export const MAX_URL_LENGTH = 2000

// Query parameters that only track where a click came from; dropped so the same
// page always gets the same address (REQ-12.3: no duplicates).
const TRACKING = /^(utm_[a-z]+|fbclid|gclid|mc_cid|mc_eid|ref|ref_src|_ga)$/i

/**
 * The address to import, tidied into the form stored as `source_url`: http or
 * https only, no user name or password, no "#…" part, no tracking parameters,
 * lower-case host, and not a private or local address (the server fetches it).
 */
export function checkImportUrl(text: string): { ok: true; url: string; host: string } | { ok: false; error: string } {
  const raw = text.trim()
  const bad = (why: string) => ({
    ok: false as const,
    error: `This address can’t be imported: ${why} Paste the full address of a recipe page, starting with https://.`,
  })
  if (!raw) return bad('it’s empty.')
  if (raw.length > MAX_URL_LENGTH) return bad('it’s too long.')
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return bad('it isn’t a web address.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return bad('only http and https pages can be imported.')
  if (url.username || url.password) return bad('it contains a user name or password.')
  const host = url.hostname.toLowerCase()
  if (!isPublicHostname(host)) return bad('it points to a private or local computer, not a public website.')
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key)
  return { ok: true, url: url.toString(), host }
}

/** False for names and literal addresses that can only be private or local. DNS is checked later too. */
export function isPublicHostname(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
  if (!h || (!h.includes('.') && !h.includes(':'))) return false // "localhost", "intranet"
  if (/(^|\.)(localhost|local|internal|lan|home|corp|test|example|invalid)$/.test(h)) return false
  if (isIPv4(h) || h.includes(':')) return !isPrivateAddress(h)
  return true
}

function isIPv4(text: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(text) && text.split('.').every((n) => Number(n) <= 255)
}

/** True for loopback, private, link-local, carrier-grade NAT, multicast, and other non-public addresses. */
export function isPrivateAddress(address: string): boolean {
  const a = address.toLowerCase().replace(/^\[|\]$/g, '')
  if (isIPv4(a)) {
    const [x, y] = a.split('.').map(Number)
    return (
      x === 0 ||
      x === 10 ||
      x === 127 ||
      (x === 100 && y >= 64 && y <= 127) || // carrier-grade NAT
      (x === 169 && y === 254) || // link-local, including cloud metadata services
      (x === 172 && y >= 16 && y <= 31) ||
      (x === 192 && y === 168) ||
      (x === 192 && y === 0) ||
      (x === 198 && (y === 18 || y === 19)) ||
      x >= 224 // multicast and reserved
    )
  }
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(a)
  if (mapped) return isPrivateAddress(mapped[1])
  return (
    a === '::' ||
    a === '::1' ||
    a.startsWith('fc') ||
    a.startsWith('fd') || // unique local
    /^fe[89ab]/.test(a) || // link-local
    a.startsWith('ff') // multicast
  )
}

/** The site's name for "Source", from the page if it says, otherwise its host without "www.". */
export function siteNameFor(host: string, fromPage?: string | null): string {
  const named = fromPage?.trim()
  if (named) return named.slice(0, 100)
  return host.replace(/^www\./, '').slice(0, 100)
}
