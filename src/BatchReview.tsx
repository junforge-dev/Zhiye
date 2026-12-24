import { useMemo, useRef, useState } from 'react'
import { ChevronRight, Link2, Unlink } from 'lucide-react'
import {
  keepBatchLinks,
  parseBatch,
  previewBatch,
  switchBatchFormat,
  type BatchFormat,
  type NewTopic,
  type NoteLink,
  type Topic,
} from './review'

type Content = {
  text: string
  format: BatchFormat
  drafts: NewTopic[]
  inactive?: NewTopic[]
}
const initial: Content = { text: '', format: 'groups', drafts: [] }

export function useReviewBatch(items: Topic[]) {
  const [content, setContent] = useState(initial)
  const field = useRef<HTMLTextAreaElement>(null)
  const origin = useRef<HTMLButtonElement>(null)
  const [target, setTarget] = useState<number>()
  const initialized = useRef(false)
  const plan = useMemo(
    () => previewBatch(content.drafts, content.drafts.length ? items : []),
    [content.drafts, items],
  )
  function begin(first?: NewTopic) {
    if (initialized.current || !first) return
    initialized.current = true
    const text = [first.title, ...(first.questions || []).map((q) => '- ' + q)].join('\n')
    if (field.current) field.current.value = text
    setContent({ format: 'groups', text, drafts: [first] })
  }
  function update(text: string, format = content.format, inlineEdit = false) {
    initialized.current = true
    setContent((previous) => {
      if (previous.text === text && previous.format === format) return previous
      const parsed = parseBatch(text, format)
      if (previous.text === text) {
        return {
          text,
          format,
          ...switchBatchFormat(previous.drafts, parsed, previous.inactive),
        }
      }
      const drafts = keepBatchLinks(
        previous.drafts,
        parsed,
        inlineEdit && previous.format === format,
      )
      return { text, format, drafts }
    })
  }
  function change(index: number, choice: Pick<NewTopic, 'link' | 'skip' | 'appendTo'>) {
    setContent((old) => ({
      ...old,
      drafts: old.drafts.map((entry, i) => (i === index ? { ...entry, ...choice } : entry)),
    }))
  }
  const attach = (index: number, link?: NoteLink) => change(index, { link })
  const skip = (index: number, value: boolean) =>
    change(index, { skip: value, appendTo: undefined })
  const append = (index: number, appendTo?: string) => change(index, { appendTo })
  return { plan, content, begin, update, attach, skip, append, field, origin, target, setTarget }
}

export function BatchReview({
  batch,
  select,
  disabled,
}: {
  batch: ReturnType<typeof useReviewBatch>
  select: (index: number) => void
  disabled: boolean
}) {
  const { content, plan, field, update, attach } = batch
  const groups = content.format === 'groups'
  const composing = useRef(false)
  const [limit, setLimit] = useState(40)
  const [opened, setOpened] = useState<number>()
  const firstError = plan.invalid ? plan.entries.findIndex((row) => row.error) : -1
  function changeFormat(format: BatchFormat) {
    if (format === content.format) return
    update(field.current?.value || '', format)
    setOpened(undefined)
    field.current?.focus()
  }
  return (
    <div className="batch-section">
      <div className="batch-formats" role="group" aria-label="批量添加方式">
        <button aria-pressed={groups} onClick={() => changeFormat('groups')}>
          标题和问题
        </button>
        <button aria-pressed={!groups} onClick={() => changeFormat('titles')}>
          每行一个标题
        </button>
      </div>
      <p className="batch-instructions" id="batch-guide">
        {groups
          ? '每组第一行是标题，问题每行一个。组与组之间空一行。'
          : '每行生成一条独立复习，留空的行会跳过。'}
      </p>
      <textarea
        id="review-batch"
        ref={field}
        rows={6}
        spellCheck={false}
        onPaste={(e) => {
          const el = e.currentTarget
          if (!el.value || (el.selectionStart === 0 && el.selectionEnd === el.value.length))
            requestAnimationFrame(() => {
              el.scrollTop = 0
            })
        }}
        aria-label={groups ? '多组标题和回忆问题' : '复习标题列表'}
        aria-describedby="batch-guide"
        defaultValue={content.text}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={(e) => {
          composing.current = false
          update(e.currentTarget.value, content.format, true)
        }}
        onChange={(e) => {
          if (composing.current) return
          const kind = (e.nativeEvent as InputEvent).inputType
          update(
            e.currentTarget.value,
            content.format,
            kind === 'insertText' ||
              kind === 'deleteContentBackward' ||
              kind === 'deleteContentForward',
          )
        }}
        placeholder={
          groups
            ? 'CT 窗宽与窗位\n窗宽控制什么？\n窗位改变时，灰阶如何变化？\n\n部分容积效应\n如何解释它的成因？'
            : 'CT 窗宽与窗位\n部分容积效应\n空间分辨率'
        }
      />
      <div className="batch-summary" aria-live="polite">
        <strong>添加预览</strong>
        {plan.entries.length > 0 && (
          <span>
            {plan.appended
              ? (plan.count ? '新建 ' + plan.count + ' 条 · ' : '') +
                '追加 ' +
                plan.appended +
                ' 题'
              : plan.count + ' 条' + (plan.questions ? ' · ' + plan.questions + ' 个问题' : '')}
          </span>
        )}
        <span className="stretch" />
        {plan.skipped > 0 && <small>跳过 {plan.skipped} 条</small>}
      </div>
      {firstError >= limit && (
        <p role="alert" className="invalid">
          第 {firstError + 1} 条有误，{plan.entries[firstError].error}
        </p>
      )}
      {!plan.entries.length ? (
        <p className="batch-empty">输入后，可以为每条复习单独选择笔记。</p>
      ) : (
        <div className="batch-preview">
          {plan.entries.slice(0, limit).map((entry, index) => {
            const expanded = opened === index
            const questions =
              entry.appending && entry.append ? entry.append.questions : entry.questions
            const canShow = !!questions.length && !entry.duplicate
            return (
              <div className="batch-entry" data-skip={entry.skip || undefined} key={index}>
                <div className="batch-line">
                  <button
                    className="batch-name"
                    disabled={!canShow}
                    title={entry.title}
                    aria-expanded={canShow ? expanded : undefined}
                    onClick={(event) => {
                      setOpened(expanded ? undefined : index)
                      if (expanded) return
                      const row = event.currentTarget.closest('.batch-entry')
                      requestAnimationFrame(() =>
                        row?.querySelector('li')?.scrollIntoView({ block: 'nearest' }),
                      )
                    }}
                  >
                    {canShow ? <ChevronRight /> : <span className="batch-dot" />}
                    <span className="truncate">{entry.title}</span>
                    {canShow && <small>{questions.length} 题</small>}
                  </button>
                  {entry.skip ? (
                    <small>{entry.duplicate ? '重复，已跳过' : '已跳过'}</small>
                  ) : entry.appending ? (
                    entry.append?.link && (
                      <span className="batch-retained truncate" title={entry.append.link.path}>
                        {entry.append.link.path.split('/').pop()}
                      </span>
                    )
                  ) : (
                    <div className="batch-link">
                      <button
                        className="pick-batch-note"
                        onClick={(e) => {
                          batch.origin.current = e.currentTarget
                          select(index)
                        }}
                        disabled={disabled}
                        title={entry.link?.path || '为这条复习选择笔记'}
                        aria-label={(entry.link ? '更换笔记' : '选择笔记') + ' · ' + entry.title}
                      >
                        <Link2 />
                        <span className="truncate">
                          {entry.link
                            ? entry.link.path.split('/').slice(-2).join(' / ')
                            : '选择笔记'}
                        </span>
                      </button>
                      {entry.link && (
                        <button
                          title="解除关联"
                          className="batch-unlink"
                          aria-label={'解除关联 · ' + entry.title}
                          disabled={disabled}
                          onClick={() => attach(index)}
                        >
                          <Unlink />
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {(entry.sameTitle || entry.appending) && (
                  <div className="batch-choice">
                    <span>
                      {entry.appending
                        ? entry.error
                          ? '无法追加'
                          : '仅追加新问题，保留进度'
                        : entry.skip
                          ? '已有同名复习'
                          : '同名，将另建一条'}
                    </span>
                    {!entry.skip && (entry.append || entry.appending) && (
                      <button
                        className="batch-append"
                        disabled={disabled}
                        onClick={() =>
                          batch.append(index, entry.appending ? undefined : entry.append?.id)
                        }
                        aria-label={(entry.appending ? '另建' : '追加问题') + ' · ' + entry.title}
                        title={
                          entry.appending ? '另建一条' : '保留原进度和关联，仅追加未收录的问题'
                        }
                      >
                        {entry.appending ? '另建一条' : '追加问题'}
                      </button>
                    )}
                    <button
                      className="batch-skip"
                      disabled={disabled}
                      onClick={() => batch.skip(index, !entry.skip)}
                      aria-label={(entry.skip ? '另建' : '跳过') + ' · ' + entry.title}
                    >
                      {entry.skip ? '另建一条' : '跳过此条'}
                    </button>
                  </div>
                )}
                {canShow && expanded && (
                  <ol>
                    {questions.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ol>
                )}
                {entry.error && (
                  <p role="alert" className="invalid">
                    {entry.error}
                  </p>
                )}
              </div>
            )
          })}
          {plan.entries.length > limit && (
            <button className="batch-more" onClick={() => setLimit((n) => n + 40)}>
              显示更多
            </button>
          )}
        </div>
      )}
    </div>
  )
}
