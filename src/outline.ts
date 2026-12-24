import type { Heading } from './model'

// Preserve the real order when heading levels are skipped. Search ignores
// folded branches, so clearing a search restores the previous tree.
export function outlineRows(items: Heading[], folded: Set<string>, search: string) {
  const query = search.trim().normalize('NFC').toLowerCase()
  const parents: Heading[] = []
  const rows: { heading: Heading; depth: number; branch: boolean; parent?: string }[] = []
  let hidden: Heading | undefined
  const owners = new Map<string, string>()
  for (const [index, heading] of items.entries()) {
    while (parents.length && parents.at(-1)!.level >= heading.level) parents.pop()
    if (query) {
      if (heading.title.normalize('NFC').toLowerCase().includes(query)) {
        rows.push({ heading, depth: 0, branch: false, parent: parents.at(-1)?.title })
      }
    } else {
      if (hidden && heading.level <= hidden.level) hidden = undefined
      if (hidden) owners.set(heading.id, hidden.id)
      else {
        const branch = items[index + 1]?.level > heading.level
        rows.push({ heading, depth: parents.length, branch })
        if (branch && folded.has(heading.id)) hidden = heading
      }
    }
    parents.push(heading)
  }
  return { rows, owners }
}
