import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type Ref,
} from 'react'
import { Plus, X } from 'lucide-react'
import { maxQuestions, maxQuestionLength, pastedQuestions } from './review'

export type QuestionEditor = {
  values: () => string[]
  focus: () => void
  replaceEmpty: (items: string[]) => boolean
}

function fit(el: HTMLTextAreaElement) {
  el.style.height = '0px'
  el.style.height = el.scrollHeight + 'px'
}

// Stable, uncontrolled fields preserve marked text and the caret across edits,
// choosing a note and switching to the batch form.
export function RecallQuestions({
  ref,
  initial = [],
  comment,
  fail,
  active,
}: {
  ref: Ref<QuestionEditor>
  initial?: string[]
  comment?: string
  fail: (message: string) => void
  active: boolean
}) {
  const [rows, setRows] = useState(() =>
    (initial.length ? initial : ['']).map((text, key) => ({ text, key })),
  )
  const serial = useRef(rows.length)
  const list = useRef<HTMLDivElement>(null)
  const focusAfter = useRef<number | undefined>(undefined)
  const fields = () => Array.from(list.current!.querySelectorAll('textarea'))
  const focus = (index: number) => {
    const el = fields()[index]
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
    el.parentElement?.scrollIntoView({ block: 'nearest' })
  }
  useImperativeHandle(ref, () => ({
    values() {
      const values = fields().map((el) => el.value)
      const i = values.findIndex(
        (value) =>
          Array.from(value.trim().replace(/\s+/gu, ' ').normalize('NFC')).length >
          maxQuestionLength,
      )
      if (i !== -1) focus(i)
      return values
    },
    focus: () => focus(0),
    replaceEmpty(items) {
      if (!items.length || fields().some((el) => el.value.trim())) return false
      insert(0, rows.length, items)
      return true
    },
  }))
  useLayoutEffect(() => {
    if (!active) return
    const node = list.current!
    const fitAll = () => fields().forEach(fit)
    fitAll()
    if (focusAfter.current !== undefined) focus(focusAfter.current)
    focusAfter.current = undefined
    let width = node.clientWidth
    const observer = new ResizeObserver(() => {
      if (width !== node.clientWidth) {
        width = node.clientWidth
        fitAll()
        const active = document.activeElement
        if (active && node.contains(active)) active.scrollIntoView({ block: 'nearest' })
      }
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [rows, active])

  function insert(index: number, remove: number, lines: string[]) {
    if (rows.length - remove + lines.length > maxQuestions) {
      fail(`每条复习最多可添加 ${maxQuestions} 个问题`)
      return
    }
    fail('')
    const next = rows.slice()
    next.splice(index, remove, ...lines.map((text) => ({ key: serial.current++, text })))
    focusAfter.current = Math.max(0, Math.min(next.length - 1, index + lines.length - 1))
    setRows(next)
  }
  function add(index: number) {
    if (!fields()[index - 1].value.trim()) focus(index - 1)
    else if (!fields()[index]?.value.trim() && index < rows.length) focus(index)
    else insert(index, 0, [''])
  }
  function adoptComment(text: string) {
    const values = fields().map((el) => el.value.trim())
    const existing = new Set(values)
    const lines = [...new Set(pastedQuestions(text))]
    const missing = lines.filter((line) => !existing.has(line))
    if (!missing.length) {
      focus(values.indexOf(lines[0]))
      return
    }
    // Reuse trailing empty rows, leaving every handwritten question intact.
    let start = values.length
    while (start && !values[start - 1]) start--
    insert(start, values.length - start, missing)
  }
  function paste(e: ClipboardEvent<HTMLTextAreaElement>, i: number) {
    const text = e.clipboardData.getData('text/plain')
    if (!/[\n\r\u2028\u2029]/.test(text)) return
    e.preventDefault()
    const el = e.currentTarget
    const lines = pastedQuestions(text)
    if (!lines.length) return
    lines[0] = el.value.slice(0, el.selectionStart) + lines[0]
    lines[lines.length - 1] += el.value.slice(el.selectionEnd)
    insert(i, 1, lines)
  }
  return (
    <div className="question-fields" role="group" aria-labelledby="question-label">
      <div className="question-head">
        <span id="question-label">回忆问题</span>
        <small>{rows.length > 1 ? rows.length + ' 个' : '可选'}</small>
        <span className="stretch" />
        <span className="question-actions">
          {comment && (
            <button
              className="review-use-comment"
              title={comment}
              onClick={() => adoptComment(comment)}
            >
              用批注作问题
            </button>
          )}
          <button className="question-add" onClick={() => add(rows.length)}>
            <Plus />
            添加问题
          </button>
        </span>
      </div>
      <div className="question-list" ref={list}>
        {rows.map(({ text, key }, i) => (
          <div key={key} className="question-line">
            <span aria-hidden="true">{i + 1}</span>
            <textarea
              className="recall-input"
              rows={1}
              spellCheck={false}
              defaultValue={text}
              aria-label={`回忆问题 ${i + 1}`}
              placeholder={
                i === 0 ? '例如，窗宽变窄时，对比度会怎样变化？' : '再写一个想考自己的问题'
              }
              onInput={(e) => fit(e.currentTarget)}
              onPaste={(e) => paste(e, i)}
              onKeyDown={(e) => {
                if (
                  e.defaultPrevented ||
                  e.nativeEvent.isComposing ||
                  e.nativeEvent.keyCode === 229
                )
                  return
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (!e.repeat) add(i + 1)
                } else if (e.key === 'Backspace' && i > 0 && !e.currentTarget.value) {
                  e.preventDefault()
                  if (!e.repeat) insert(i, 1, [])
                }
              }}
            />
            <button
              className="remove-question"
              title={rows.length === 1 ? '清空问题' : '删除问题'}
              aria-label={`删除问题 ${i + 1}`}
              onClick={() => insert(i, 1, rows.length === 1 ? [''] : [])}
            >
              <X />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
