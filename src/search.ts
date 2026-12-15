import { useEffect, useState } from 'react'
import { isHTML, native, type FileEntry, type Index } from './model'

type Hit = { path: string; before: string; match: string; after: string }
type Batch = { hits: Hit[]; processed: number; skipped: number }
export type SearchRow = FileEntry & { snippet?: Hit }
type Results = {
  id: string
  index: Index
  revision: number
  query: string
  rows: SearchRow[]
  progress: string
  done: boolean
}

const limit = 200
const emptyRows: SearchRow[] = []
// Keep one native batch in flight. A new query, rescan or folder switch
// cancels scheduling. No library-wide plaintext index is built or retained.
export function useBodySearch(id: string, index: Index, query: string, revision: number) {
  const [results, setResults] = useState<Results>()
  useEffect(() => {
    if (!query || query.length > 128) {
      setResults(undefined)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(async () => {
      const sources = index.searchable.filter((entry) => !isHTML(entry.path))
      const rows: SearchRow[] = []
      let cursor = 0,
        skipped = 0,
        lastRender = 0
      const render = (progress: string, done = false) => {
        if (!cancelled) setResults({ id, index, query, revision, rows: [...rows], progress, done })
      }
      try {
        while (cursor < sources.length) {
          const paths = sources.slice(cursor, cursor + 48).map((entry) => entry.path)
          const part = await native<Batch>('searchText', { id, query, paths })
          if (cancelled) return
          if (!part || !part.processed || part.processed > paths.length) throw new Error()
          cursor += part.processed
          skipped += part.skipped
          for (const snippet of part.hits) {
            const entry = index.byPath.get(snippet.path)
            if (entry) rows.push({ ...entry, snippet })
            if (rows.length >= limit) {
              render(`已显示前 ${limit} 篇，请细化关键词`, true)
              return
            }
          }
          if (lastRender === 0 || performance.now() - lastRender > 90) {
            render(`已查 ${cursor} / ${sources.length} 篇 · 匹配 ${rows.length} 篇`)
            lastRender = performance.now()
          }
        }
        render(
          `匹配 ${rows.length} / ${sources.length} 篇${skipped ? ' · 跳过 ' + skipped + ' 篇' : ''}`,
          true,
        )
      } catch {
        render('无法完成搜索，请刷新笔记库后重试', true)
      }
    }, 260)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [id, index, query, revision])
  if (
    results?.id === id &&
    results.index === index &&
    results.query === query &&
    results.revision === revision
  )
    return results
  return {
    rows: emptyRows,
    progress: query.length > 128 ? '搜索词最长 128 个字符' : query ? '正在搜索 Markdown…' : '',
    done: false,
  }
}
