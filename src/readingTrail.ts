import type { Page } from './model'

// Volatile navigation history. The persisted reading list still stores at
// most one checkpoint per note, never the navigation group or a search term.
export type Trail = { pages: Page[]; at: number; group?: symbol }
export type Detour = { from: Page; to: Page; group?: symbol }

export function trailTarget(trail: Trail, step: -1 | 1, resolve: (path: string) => string | undefined) {
  const { pages, at } = trail
  for (let i = at + step; pages[i]; i += step) {
    const path = resolve(pages[i].path)
    if (!path) continue
    // If a note between two visits has become unavailable, keep distinct
    // locations in the same document but skip a redundant visit to the top.
    const here = pages[at]
    const visit = pages[i]
    if (!here || i === at + step || path !== here.path) return i
    if (Math.abs((visit.position ?? 0) - (here.position ?? 0)) > 2) return i
    if (visit.place && here.place && (visit.place.index !== here.place.index ||
      visit.place.fingerprint !== here.place.fingerprint)) return i
    if (visit.position === undefined && visit.anchor && visit.anchor !== here.anchor) return i
  }
  return -1
}

export function addVisit(trail: Trail, next: Page) {
  trail.group = undefined
  trail.pages.length = trail.at + 1
  trail.pages.push({ ...next })
  if (trail.pages.length > 100) trail.pages.shift()
  trail.at = trail.pages.length - 1
}

export function recordDetour(trail: Trail, { from, to, group }: Detour) {
  if (
    from.path !== to.path || from.path !== trail.pages[trail.at]?.path ||
    from.position === undefined || to.position === undefined ||
    Math.abs(from.position - to.position) <= 2
  ) return false

  if (group && group === trail.group && trail.at === trail.pages.length - 1) {
    // Find-as-you-type and repeated Next/Previous belong to one excursion.
    trail.pages[trail.at] = to
  } else {
    trail.pages[trail.at] = from
    addVisit(trail, to)
    trail.group = group
  }
  return true
}

// Called only after a filesystem move or a source match has been verified.
export function rebaseVisits(trail: Trail, from: string, to: string) {
  for (let i = 0; i < trail.pages.length; i++) {
    const page = trail.pages[i]
    if (page.path === from) trail.pages[i] = { ...page, path: to }
  }
}
