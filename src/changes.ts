// A compact, transient comparison of the rendered blocks in the open note.
// No original passages, synthetic IDs or history are written to disk.
export function blockSignature(content: string) {
  let a = 2166136261, b = 5381
  for (let i = 0; i < content.length; i++) {
    const unit = content.charCodeAt(i)
    a = Math.imul(a ^ unit, 16777619)
    b = (Math.imul(b, 33) ^ unit) >>> 0
  }
  return (a >>> 0).toString(36).padStart(7, '0') + b.toString(36)
}

export type ChangeGroup = { at: number; added: number; removed: number }

// The resource origin can change on a new read of the same document. Keep
// the relative path and fragment in the comparison, not the temporary URL.
export function renderedSignature(block: Element) {
  const markup = block.outerHTML
  return blockSignature(markup.includes('data-local=') ? markup.replace(
    /(src=")(?:paperres:\/\/[^/"]+|https:\/\/[0-9a-f]+\.notes\.zhiye\.invalid)(\/[^"]*?)\?v=\d+(?=["#])/gi,
    '$1$2',
  ) : markup)
}

// Match equal paragraphs in order. Strip matching ends first, then find a
// longest increasing chain of corresponding occurrences. This keeps memory
// linear even for a long document containing thousands of identical lines.
export function changeGroups(before: readonly string[], after: readonly string[]): ChangeGroup[] {
  let first = 0, a = before.length, b = after.length
  while (first < a && first < b && before[first] === after[first]) first++
  while (a > first && b > first && before[a - 1] === after[b - 1]) { a--; b-- }
  if (a === first && b === first) return []
  if (a === first || b === first) return [{at: first, added: b - first, removed: a - first}]
  const positions = new Map<string, number[]>()
  for (let i = a - 1; i >= first; i--) {
    const list = positions.get(before[i])
    if (list) list.push(i)
    else positions.set(before[i], [i])
  }
  type Anchor = { old: number; next: number; prev?: Anchor }
  const chain: Anchor[] = []
  for (let i = first; i < b; i++) {
    const old = positions.get(after[i])?.pop()
    if (old === undefined) continue
    let lo = 0, hi = chain.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (chain[mid].old < old) lo = mid + 1
      else hi = mid
    }
    chain[lo] = { old, next: i, prev: chain[lo - 1] }
  }
  const groups: ChangeGroup[] = []
  function add(left: number, right: number) {
    if (a !== left || b !== right) groups.push({at: right, added: b - right, removed: a - left})
  }
  for (let pair = chain.at(-1); pair; pair = pair.prev) {
    add(pair.old + 1, pair.next + 1)
    a = pair.old
    b = pair.next
  }
  add(first, first)
  return groups.reverse()
}

export type Revision = {
  article: HTMLElement
  groups: ChangeGroup[]
  dismiss: () => void
}
