// Fetching a recipe page politely and safely (REQ-12.2, BR-3, NFR-27; decision 32).
// Server only. One page per request, after its site's robots.txt allows it.
// Only public addresses are fetched: every host, including after a redirect,
// is looked up and refused if it leads to a private or local address.

import { lookup } from 'node:dns/promises'
import { isAllowedByRobots, IMPORT_USER_AGENT } from '@/lib/import/robots'
import { isPrivateAddress, isPublicHostname } from '@/lib/import/url'

const TIMEOUT_MS = 10_000
const MAX_PAGE_BYTES = 3 * 1024 * 1024
const MAX_ROBOTS_BYTES = 512 * 1024
const MAX_REDIRECTS = 4

export const USER_AGENT = `${IMPORT_USER_AGENT}/1.0 (Forkful recipe import, one page at a time; +https://forkful-recipe-manager.vercel.app/help)`

/** A problem with the page or its site; the message is shown to the admin and recorded. */
export class ImportProblem extends Error {
  constructor(
    message: string,
    readonly kind: 'rejected' | 'failed', // rejected: the site's rules say no (BR-3); failed: couldn't be read
  ) {
    super(message)
  }
}

async function assertPublic(host: string): Promise<void> {
  if (!isPublicHostname(host)) throw new ImportProblem('The address leads to a private or local computer, so it wasn’t fetched.', 'rejected')
  let addresses: { address: string }[]
  try {
    addresses = await lookup(host, { all: true })
  } catch {
    throw new ImportProblem(`The site ${host} couldn’t be found. Check the address for typos.`, 'failed')
  }
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
    throw new ImportProblem('The address leads to a private or local computer, so it wasn’t fetched.', 'rejected')
  }
}

/** Read a body, stopping at `max` bytes. */
async function readLimited(res: Response, max: number): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > max) {
      await reader.cancel()
      throw new ImportProblem('The page is too large to read (over 3 MB).', 'failed')
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

/** GET a public address, following a few redirects, each checked again. */
async function politeGet(url: string, accept: string): Promise<{ res: Response; finalUrl: string }> {
  let current = new URL(url)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublic(current.hostname)
    let res: Response
    try {
      res = await fetch(current, {
        headers: { 'user-agent': USER_AGENT, accept },
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: 'no-store',
      })
    } catch (err) {
      const timedOut = err instanceof Error && err.name === 'TimeoutError'
      throw new ImportProblem(
        timedOut ? 'The site took longer than 10 seconds to answer. Try again later.' : 'The site couldn’t be reached. It may be down; try again later.',
        'failed',
      )
    }
    const location = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current)
      if (current.protocol !== 'https:' && current.protocol !== 'http:') {
        throw new ImportProblem('The page redirects somewhere that isn’t a web page.', 'failed')
      }
      continue
    }
    return { res, finalUrl: current.toString() }
  }
  throw new ImportProblem('The page redirects too many times.', 'failed')
}

/**
 * BR-3: what the site's robots.txt says about fetching `url` as ForkfulBot.
 * No robots.txt (or 4xx) means allowed, as the standard says; an error from the
 * site (5xx) or no answer means we can't tell, so we don't fetch.
 */
export async function robotsAllow(url: string): Promise<boolean> {
  const page = new URL(url)
  const { res } = await politeGet(new URL('/robots.txt', page).toString(), 'text/plain')
  if (res.status >= 500) {
    throw new ImportProblem('The site’s robots.txt couldn’t be checked (the site returned an error), so the page wasn’t fetched. Try again later.', 'failed')
  }
  if (res.status >= 400 || !res.ok) return true
  const text = await readLimited(res, MAX_ROBOTS_BYTES).catch(() => '')
  return isAllowedByRobots(text, `${page.pathname}${page.search}`)
}

/** The page's HTML and its X-Robots-Tag header. */
export async function fetchPage(url: string): Promise<{ html: string; robotsHeader: string | null; finalUrl: string }> {
  const { res, finalUrl } = await politeGet(url, 'text/html,application/xhtml+xml')
  if (res.status === 401 || res.status === 403) {
    throw new ImportProblem(`The site refused to send the page (HTTP ${res.status}). It may not allow automated reading.`, 'rejected')
  }
  if (res.status === 404 || res.status === 410) throw new ImportProblem('The page wasn’t found on the site (HTTP 404). Check the address.', 'failed')
  if (!res.ok) throw new ImportProblem(`The site answered with an error (HTTP ${res.status}). Try again later.`, 'failed')
  const type = res.headers.get('content-type') ?? ''
  if (type && !/html|xml/i.test(type)) throw new ImportProblem('The address isn’t a web page (it’s a file or something else).', 'failed')
  return { html: await readLimited(res, MAX_PAGE_BYTES), robotsHeader: res.headers.get('x-robots-tag'), finalUrl }
}
