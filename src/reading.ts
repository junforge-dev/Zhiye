import type { Page } from './model'

export type Reading = { favorites: string[]; recent: Page[] }
export const maxFavorites = 1000

// Some editors write a new file in another folder and delete the original.
// Only follow an unambiguous, newly appearing name in this library. This
// changes what is displayed, never the location of a saved annotation.
export function newPathForNote(path: string, previous: string[], next: string[]) {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const sameName = (item: string) => item === name || item.endsWith('/' + name)
  if (!previous.includes(path) || previous.some((p) => p !== path && sameName(p))) return
  const matches = next.filter(sameName)
  if (matches.length === 1 && matches[0] !== path) return matches[0]
}
const maxRecent = 100
const bounded = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const pathOK = (path: unknown): path is string =>
  typeof path === 'string' &&
  path.length > 0 &&
  path.length <= 4096 &&
  !path.split('/').some((p) => !p || p === '..' || p === '.')

// Keep only paths, scroll offsets and a small block fingerprint. Never persist
// literal note text, URL fragments, JavaScript trust or search terms.
export function checkpoint(page: Page): Page {
  const result: Page = { path: page.path }
  if (/\.html?$/i.test(page.path)) return result
  if (bounded(page.position, 0, 1e9)) result.position = Math.round(page.position)
  const p = page.place
  if (
    p &&
    result.position &&
    Number.isInteger(p.index) &&
    bounded(p.index, 0, 1e7) &&
    bounded(p.top, -1e8, 1e6) &&
    typeof p.fingerprint === 'string' &&
    /^[0-9a-z]{1,14}$/.test(p.fingerprint)
  ) {
    result.place = { index: p.index, top: Math.round(p.top), fingerprint: p.fingerprint }
  }
  return result
}

export function loadReading(json?: string): Reading {
  const result: Reading = { favorites: [], recent: [] }
  if (!json || json.length > 1_048_576) return result
  try {
    const source = JSON.parse(json)
    if (Array.isArray(source?.favorites))
      result.favorites = Array.from(new Set<string>(source.favorites.filter(pathOK))).slice(
        0,
        maxFavorites,
      )
    if (Array.isArray(source?.recent)) {
      const seen = new Set<string>()
      for (const entry of source.recent) {
        if (!pathOK(entry?.path) || seen.has(entry.path)) continue
        seen.add(entry.path)
        result.recent.push(checkpoint(entry))
        if (seen.size === maxRecent) break
      }
    }
  } catch {
    /* A malformed snapshot must not prevent reading the library. */
  }
  return result
}

export function markVisit(reading: Reading, page: Page): Reading {
  const recent = [checkpoint(page), ...reading.recent.filter((p) => p.path !== page.path)]
  return { ...reading, recent: recent.slice(0, maxRecent) }
}

// Use two independent 32-bit accumulators. A match is a hint for restoring a
// paragraph near the old index, never a document identifier.
export function fingerprint(text: string): string {
  let a = 0x811c9dc5,
    b = 5381
  for (let i = 0; i < Math.min(112, text.length); i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619)
    b = (Math.imul(b, 33) ^ text.charCodeAt(i)) >>> 0
  }
  return (a >>> 0).toString(36).padStart(7, '0') + b.toString(36)
}
