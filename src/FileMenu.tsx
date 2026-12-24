import { useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react'
import { EyeOff, Copy, FolderSearch, ExternalLink, Star, ListPlus } from 'lucide-react'
import { isHTML, type FileEntry, type Index } from './model'
import { revealLabel, windows } from './platform'

export type FileTarget = { item: FileEntry; x: number; y: number }

export function FileMenu({
  target,
  index,
  saved,
  close,
  retarget,
  review,
  hideFolder,
  act,
}: {
  target: FileTarget
  index: Index
  saved: boolean
  review?: (path: string) => void
  close: () => void
  retarget: (target: FileTarget) => void
  hideFolder: (name: string) => void
  act: (action: string, path: string) => void
}) {
  const panel = useRef<HTMLElement>(null)
  const { item, x, y } = target
  useLayoutEffect(() => {
    const menu = panel.current!
    const position = () => {
      const { offsetWidth, offsetHeight } = menu
      menu.style.left = Math.max(8, Math.min(innerWidth - offsetWidth - 8, x + 2)) + 'px'
      menu.style.top = Math.max(8, Math.min(innerHeight - offsetHeight - 8, y + 2)) + 'px'
    }
    position()
    menu.querySelector('button')?.focus({ preventScroll: true })
    window.addEventListener('resize', position)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('blur', close)
    }
  }, [target, close])

  function keys(e: KeyboardEvent) {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      e.stopPropagation()
      close()
      document.getElementById('note-tree')?.focus({ preventScroll: true })
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const buttons = [...panel.current!.querySelectorAll('button')]
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? buttons.length - 1
          : current + (e.key === 'ArrowDown' ? 1 : -1)
    buttons[(next + buttons.length) % buttons.length].focus()
  }

  // The layer covers even a sandboxed HTML note. Consume outside clicks here
  // and let a second right-click target a different row without opening it.
  function secondary(e: MouseEvent) {
    e.preventDefault()
    if (e.target !== e.currentTarget) return
    const row = document
      .elementsFromPoint(e.clientX, e.clientY)
      .find((node) => node.matches('#note-tree .tree-row')) as HTMLElement | undefined
    const entry = row && (index.byPath.get(row.title) || index.folders.get(row.title))
    if (entry) retarget({ item: entry, x: e.clientX, y: e.clientY })
    else close()
  }

  return (
    <div
      data-popup
      className="context-layer"
      onContextMenu={secondary}
      onClickCapture={(e) => {
        if (e.button !== 0 || (!windows && e.ctrlKey)) {
          e.preventDefault()
          e.stopPropagation()
        } else if (e.target === e.currentTarget) close()
      }}
    >
      <section
        ref={panel}
        className="popover context"
        role="menu"
        aria-label={item.name}
        onKeyDown={keys}
      >
        {item.children ? (
          <button role="menuitem" onClick={() => hideFolder(item.name)}>
            <EyeOff />
            隐藏同名目录…
          </button>
        ) : (
          <>
            <button role="menuitem" onClick={() => act('favorite', item.path)}>
              <Star />
              {saved ? '取消收藏' : '加入收藏'}
            </button>
            {review && (
              <button
                role="menuitem"
                className="review-from-file"
                onClick={() => review(item.path)}
              >
                <ListPlus />
                添加到复习…
              </button>
            )}
            {!isHTML(item.path) && (
              <button role="menuitem" onClick={() => act('typora', item.path)}>
                <ExternalLink />用 Typora 打开
              </button>
            )}
            <button role="menuitem" onClick={() => act('copyPath', item.path)}>
              <Copy />
              复制文件路径
            </button>
            <button role="menuitem" onClick={() => act('reveal', item.path)}>
              <FolderSearch />
              {revealLabel}
            </button>
          </>
        )}
      </section>
    </div>
  )
}
