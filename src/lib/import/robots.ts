// robots.txt rules (REQ-12.2, BR-3; decision 32). Pure: the import fetches the
// site's robots.txt and asks isAllowedByRobots() before fetching the page.
// Follows the robots.txt standard (RFC 9309): the most specific matching
// user-agent group applies, the longest matching rule wins, and Allow wins a tie.

export const IMPORT_USER_AGENT = 'ForkfulBot'

type Rule = { allow: boolean; pattern: string }
type Group = { agents: string[]; rules: Rule[] }

function parse(text: string): Group[] {
  const groups: Group[] = []
  let current: Group | null = null
  let lastWasAgent = false
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim()
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line)
    if (!m) continue
    const key = m[1].toLowerCase()
    const value = m[2].trim()
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(value.toLowerCase())
      lastWasAgent = true
    } else if ((key === 'allow' || key === 'disallow') && current) {
      lastWasAgent = false
      if (key === 'disallow' && value === '') continue // "Disallow:" with nothing allows everything
      current.rules.push({ allow: key === 'allow', pattern: value })
    } else {
      lastWasAgent = false
    }
  }
  return groups
}

/** "*" matches anything, "$" at the end anchors it; everything else is literal. */
function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$')
  const body = anchored ? pattern.slice(0, -1) : pattern
  const regex = body.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')
  return new RegExp(`^${regex}${anchored ? '$' : ''}`).test(path)
}

/** Percent-decode what's safe to compare, so "/a%2Db" and "/a-b" match the same rules. */
function normalizePath(path: string): string {
  try {
    return decodeURI(path)
  } catch {
    return path
  }
}

/**
 * Whether robots.txt lets `agent` fetch `pathAndQuery` (like "/recipes/soup?x=1").
 * The group for our agent name applies if there is one, otherwise the "*" group;
 * with no rules for us at all, everything is allowed.
 */
export function isAllowedByRobots(robotsTxt: string, pathAndQuery: string, agent = IMPORT_USER_AGENT): boolean {
  const groups = parse(robotsTxt)
  const name = agent.toLowerCase()
  const own = groups.filter((g) => g.agents.some((a) => a !== '*' && name.includes(a)))
  const chosen = own.length ? own : groups.filter((g) => g.agents.includes('*'))
  const rules = chosen.flatMap((g) => g.rules)
  const path = normalizePath(pathAndQuery || '/')

  let best: Rule | null = null
  for (const rule of rules) {
    const pattern = normalizePath(rule.pattern)
    if (!matches(pattern, path)) continue
    if (!best || pattern.length > best.pattern.length || (pattern.length === best.pattern.length && rule.allow && !best.allow)) {
      best = { allow: rule.allow, pattern }
    }
  }
  return best ? best.allow : true
}
