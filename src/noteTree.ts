import type { FileEntry } from './model'

// Search the same visible tree used for reading. Include only the ancestors
// of matching files, preserving the notebook's existing order at every level.
export function matchingPaths(roots: FileEntry[], query: string) {
  const words = query.trim().split(/\s+/u).filter(Boolean)
  if (!words.length) return
  const paths = new Set<string>()
  let count = 0
  function visit(node: FileEntry) {
    if (node.children) {
      const before = count
      node.children.forEach(visit)
      if (count === before) return
    } else {
      if (!words.every((word) => node.key.includes(word))) return
      count++
    }
    paths.add(node.path)
  }
  roots.forEach(visit)
  return { paths, count }
}

export function visibleRows(
  roots: FileEntry[],
  expanded: ReadonlySet<string>,
  matching?: ReadonlySet<string>,
) {
  const rows: FileEntry[] = []
  function walk(nodes: FileEntry[]) {
    for (const node of nodes) {
      if (matching && !matching.has(node.path)) continue
      rows.push(node)
      if (node.children && expanded.has(node.path)) walk(node.children)
    }
  }
  walk(roots)
  return rows
}

export function toggleFolder(open: ReadonlySet<string>, path: string) {
  const next = new Set(open)
  if (next.has(path)) next.delete(path)
  else next.add(path)
  return next
}
