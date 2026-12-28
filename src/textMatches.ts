export type MatchOptions = {
  caseSensitive?: boolean
  word?: 'prefix' | 'whole'
}

// Small result sets are highlighted together. For frequent words, keep a
// sparse index and replay at most 127 matches when navigating to any result.
export function textMatches(text: string, needle: string, options?: MatchOptions) {
  const offsets: number[] = []
  let literal = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (options?.word) {
    // UIKit's word matching treats a whole variable, including its subscript,
    // as one identifier. Adjacent Chinese prose need not have spaces.
    const word = '[\\p{Script=Latin}\\p{Script=Greek}\\p{N}\\p{M}_]'
    literal = '(?<!' + word + ')' + literal
    if (options.word === 'whole') literal += '(?!' + word + ')'
  }
  const pattern = new RegExp(literal, options?.caseSensitive ? 'gu' : 'giu')
  const dense = 512,
    stride = 128
  let count = 0
  if (needle) {
    for (let hit = pattern.exec(text); hit; hit = pattern.exec(text)) {
      if (count < dense || count % stride === 0) offsets.push(hit.index)
      count++
    }
  }
  return {
    count,
    at(index: number) {
      if (!Number.isInteger(index) || index < 0 || index >= count)
        throw new RangeError('无效的匹配位置')
      const slot = index < dense ? index : dense + Math.floor((index - dense) / stride)
      pattern.lastIndex = offsets[slot]
      const replay = index < dense ? 0 : index % stride
      for (let i = 0; i < replay; i++) pattern.test(text)
      const hit = pattern.exec(text)!
      return { start: hit.index, end: pattern.lastIndex - 1 }
    },
  }
}
