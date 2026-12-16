import { useRef, useState, type InputHTMLAttributes } from 'react'

// Let the native input keep its marked text and selection while the IME is
// active. Only committed text should filter notes or move a find highlight.
export function useSearchInput(initial = '') {
  const field = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  const committedAt = useRef(-Infinity)
  const [text, commit] = useState(initial)

  function setText(value: string) {
    if (field.current) field.current.value = value
    composing.current = false
    committedAt.current = -Infinity
    commit(value)
  }

  const handlers: InputHTMLAttributes<HTMLInputElement> = {
    defaultValue: initial,
    onCompositionStart() {
      composing.current = true
    },
    onCompositionEnd(e) {
      composing.current = false
      committedAt.current = performance.now()
      commit(e.currentTarget.value)
    },
    onChange(e) {
      if (!composing.current) commit(e.currentTarget.value)
    },
    onKeyDownCapture(e) {
      // WebKit can end composition just before dispatching its confirming
      // keydown, with isComposing already false. Keyup releases the guard.
      const key = e.nativeEvent
      const finishing =
        (key.key === 'Enter' || key.key === 'Escape') &&
        performance.now() - committedAt.current < 60
      if (composing.current || key.isComposing || key.keyCode === 229 || finishing) {
        e.stopPropagation()
      }
    },
    onKeyUp() {
      committedAt.current = -Infinity
    },
  }
  return { field, text, setText, handlers }
}
