import { ChevronDown, ChevronUp, FileDiff, X } from 'lucide-react'
import { useLayoutEffect, useMemo, useState } from 'react'
import { navigateReading } from './Reader'
import type { Revision } from './changes'

export function ChangeNavigator({ revision }: { revision: Revision }) {
  const [current, setCurrent] = useState<{ revision: Revision; index: number }>()
  const index = current?.revision === revision ? current.index : -1
  const session = useMemo(() => Symbol(), [revision])
  const { groups, article } = revision
  const total = groups.length
  const group = groups[index]
  const label = group
    ? group.added === 0
      ? '此处有删减'
      : group.removed === 0
        ? '此处有新增'
        : '此处内容有改动'
    : '查看本次更新'
  function move(by: number) {
    setCurrent({ revision, index: (Math.max(0, index) + by + total) % total })
  }
  useLayoutEffect(() => {
    if (!current || !group) return
    const pane = article.closest<HTMLElement>('.scroller')
    if (!pane || !article.isConnected) return
    const block = article.children[group.at]
    const target = block || article.lastElementChild
    if (!target) return
    const selected: Element[] = []
    if (group.added === 0) {
      target.setAttribute('data-change-edge', block ? 'before' : 'after')
      selected.push(target)
    } else {
      // Keep the marker independent of highlights, line boxes and paragraph
      // height. Limit simultaneous painting after a whole-document rewrite.
      for (let i = 0; i < Math.min(group.added, 32); i++) {
        const el = article.children[group.at + i]
        if (!el) break
        el.setAttribute('data-change-edge', 'content')
        selected.push(el)
      }
    }
    const rect = target.getBoundingClientRect()
    const edge = block ? rect.top : rect.bottom
    navigateReading(pane, () => {
      pane.scrollTop += Math.round(edge - pane.getBoundingClientRect().top - Math.max(76, pane.clientHeight * 0.24))
    }, session)
    return () => {
      for (const el of selected) el.removeAttribute('data-change-edge')
    }
  }, [current, group, article, session])
  return (
    <div className="revision" role="group" aria-label="本篇更新" onKeyDown={(e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        revision.dismiss()
      }
    }}>
      {group && total > 1 && (
        <button title="上一处更新" aria-label="上一处更新" onClick={() => move(-1)}>
          <ChevronUp />
        </button>
      )}
      <button className="revision-label" aria-live="polite" onClick={() => move(0)}
        title={group ? label + '，点按重新定位' : '查看 ' + total + ' 处更新'}
        aria-label={group ? label + '，第 ' + (index + 1) + ' 处，共 ' + total + ' 处' : '查看 ' + total + ' 处更新'}>
        {!group ? <><FileDiff /><span>{total} 处更新</span></> :
          total === 1 ? (group.added === 0 ? '此处有删减' : '定位更新') :
          <>{group.added === 0 && <span>删减</span>}{index + 1} / {total}</>}
      </button>
      {group && total > 1 && (
        <button title="下一处更新" aria-label="下一处更新" onClick={() => move(1)}>
          <ChevronDown />
        </button>
      )}
      <button title="清除更新提示" aria-label="清除更新提示" onClick={revision.dismiss}>
        <X />
      </button>
    </div>
  )
}
