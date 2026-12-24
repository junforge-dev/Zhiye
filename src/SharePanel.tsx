import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Globe2,
  Link2,
  LockKeyhole,
  QrCode,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { native, isHTML } from './model'
import { scrub, snapshot, type Snapshot, type Source } from './sharePage'
import { SharePreview } from './SharePreview'
import './share.css'

type Entry = {
  id: string
  url: string
  title: string
  hasPassword: boolean
  updatedAt: string
  expiresAt?: string
  days?: number
}
type Mode = 'note' | 'settings' | 'list' | 'preview' | 'qr' | 'revoke' | 'clear'
const until = (link: Entry) =>
  link.expiresAt ? new Date(link.expiresAt).toLocaleDateString('zh-CN') + ' 到期' : '长期有效'

export function SharePanel({ source, close }: { source: Source; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { id, path } = source
  const [mode, setMode] = useState<Mode>('note')
  const [base, setBase] = useState('')
  const [address, setAddress] = useState('')
  const [token, setToken] = useState('')
  const [title, setTitle] = useState('')
  const [password, setPassword] = useState('')
  const [remove, setRemove] = useState(false)
  const [days, setDays] = useState(7)
  const [page, setPage] = useState<Snapshot>()
  const [interactive, setInteractive] = useState(false)
  const selected = interactive ? page?.rich : page
  const standalone = interactive && isHTML(path)
  const [link, setLink] = useState<Entry>()
  const [entries, setEntries] = useState<Entry[]>([])
  const [target, setTarget] = useState<Entry>()
  const [back, setBack] = useState<Mode>('note')
  const [qr, setQr] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const [ready, setReady] = useState(false)
  const [revision, reload] = useState(0)
  const call = <T,>(op: string, fields: Record<string, unknown> = {}) =>
    native<T>('share', { id, path, base, op, ...fields })
  function go(next: Mode) {
    setMode(next)
    setError('')
    setToken('')
    setNotice('')
    dialog.current?.scrollTo(0, 0)
  }
  async function run(label: string, action: () => Promise<void>) {
    if (busy) return
    setBusy(label)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy('')
    }
  }
  function restoreLink(item?: Entry) {
    setLink(item)
    if (item) setTitle(item.title)
    setDays(item?.days ?? 7)
    setPassword('')
    setRemove(false)
  }
  async function info() {
    const { base, link } = await call<{ base: string; link?: Entry }>('info')
    setBase(base)
    setAddress(base)
    restoreLink(link)
    return link
  }
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    void info()
      .then(() => setReady(true))
      .catch(() => setError('无法读取分享配置，请重新打开笔记。'))
    return () => el.close()
  }, [])
  useEffect(() => {
    let stopped = false,
      ticket = ''
    const release = () => void call('release', { ticket }).catch(() => {})
    setInteractive(false)
    setPage(undefined)
    setProblem('')
    void snapshot(source)
      .then((next) => {
        ticket = next.ticket
        if (stopped) {
          release()
          return
        }
        setPage(next)
        setTitle((existing) => existing || next.title)
      })
      .catch((err) => {
        if (!stopped)
          setProblem(err instanceof Error ? err.message : '无法准备这一篇，请检查笔记文件。')
      })
    return () => {
      stopped = true
      if (ticket) release()
    }
  }, [revision])

  const settings = () => {
    setAddress(base)
    go('settings')
  }
  function configure(clear = false) {
    void run('正在保存', async () => {
      await call('settings', {
        base: address,
        token: clear ? '' : token,
        clear,
      })
      setInteractive(false)
      const saved = await info()
      setTitle(saved?.title || page?.title || '')
      setEntries([])
      go('note')
      setNotice(clear ? '已从钥匙串移除令牌' : '分享设置已保存')
    })
  }
  function list() {
    void run('正在获取列表', async () => {
      setEntries(await call<Entry[]>('list'))
      await info()
      go('list')
    })
  }
  function publish() {
    if (!page || !selected?.html) return
    void run(link ? '正在更新' : '正在创建', async () => {
      if (scrub(title) !== title) throw new Error('标题中含有本地路径，请修改。')
      if (interactive && page.demos > 24) throw new Error('一篇最多分享 24 段交互演示。')
      if (new TextEncoder().encode(selected.html).length > 4194304)
        throw new Error('分享正文超过 4 MB，请精简后再分享。')
      const item = await call<Entry>(link ? 'update' : 'create', {
        ...(link ? { shareId: link.id } : {}),
        title: title.trim(),
        html: selected.html,
        interactive,
        ticket: page.ticket,
        days,
        ...(password || remove ? { password } : {}),
      })
      restoreLink(item)
      setNotice(link ? '已更新，链接保持不变' : '分享链接已创建')
    })
  }
  function actions(item: Entry) {
    return (
      <div className="pub-actions">
        <button
          title="复制链接"
          aria-label="复制链接"
          disabled={!!busy}
          onClick={() =>
            void run('正在复制', async () => {
              if (!(await native('copy', { text: item.url }))) throw new Error('未能复制链接')
              setNotice('链接已复制')
            })
          }
        >
          <Copy />
        </button>
        <button
          title="在浏览器打开"
          aria-label="在浏览器打开"
          disabled={!!busy}
          onClick={() =>
            void run('正在打开', async () => {
              if (!(await native('external', { path: item.url }))) throw new Error('未能打开浏览器')
            })
          }
        >
          <ExternalLink />
        </button>
        <button
          title="查看二维码"
          aria-label="查看二维码"
          disabled={!!busy}
          onClick={() =>
            void run('正在生成', async () => {
              setQr(await call<string>('qr', { url: item.url }))
              setTarget(item)
              setBack(mode)
              go('qr')
            })
          }
        >
          <QrCode />
        </button>
        <button
          className="pub-delete"
          title="撤销分享"
          aria-label="撤销分享"
          disabled={!!busy}
          onClick={() => {
            setTarget(item)
            setBack(mode)
            go('revoke')
          }}
        >
          <Trash2 />
        </button>
      </div>
    )
  }
  const heading = {
    clear: '移除发布令牌',
    note: '分享为网页',
    settings: '分享设置',
    list: '已分享的网页',
    preview: '分享内容预览',
    revoke: '撤销分享',
    qr: '扫码阅读',
  }[mode]
  return (
    <dialog
      ref={dialog}
      data-popup
      className="pub"
      aria-label={heading}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="pub-top">
        {mode === 'note' ? (
          <Globe2 />
        ) : (
          <button
            title="返回"
            aria-label="返回"
            disabled={!!busy}
            onClick={() => go(mode === 'qr' || mode === 'revoke' ? back : 'note')}
          >
            <ArrowLeft />
          </button>
        )}
        <strong>{heading}</strong>
        <span className="stretch" />
        {mode === 'list' && (
          <button title="刷新列表" aria-label="刷新列表" disabled={!!busy} onClick={list}>
            <RefreshCw />
          </button>
        )}
        {mode === 'note' && (
          <button
            aria-label="分享设置"
            title="分享设置"
            disabled={!!busy || !ready}
            onClick={settings}
          >
            <Settings2 />
          </button>
        )}
        <button title="关闭" aria-label="关闭分享" disabled={!!busy} onClick={close}>
          <X />
        </button>
      </div>
      {mode === 'note' && (
        <>
          {link && (
            <div className="pub-link">
              <div>
                <Link2 />
                <b>
                  {link.hasPassword ? '密码访问' : '持链接可见'} · {until(link)}
                </b>
              </div>
              <div>
                <span className="truncate" title={link.url}>
                  {link.url}
                </span>
                {actions(link)}
              </div>
            </div>
          )}
          {page ? (
            <>
              <label className="pub-title">
                网页标题
                <input
                  aria-label="网页标题"
                  value={title}
                  maxLength={120}
                  disabled={!!busy}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <div className="pub-row">
                <span>有效期</span>
                <div className="pub-days" role="group" aria-label="从发布时起的有效期">
                  {[1, 7, 30, 0].map((d) => (
                    <button
                      key={d}
                      disabled={!!busy}
                      aria-pressed={days === d}
                      onClick={() => setDays(d)}
                    >
                      {d ? d + ' 天' : '长期'}
                    </button>
                  ))}
                </div>
              </div>
              <label className="pub-row">
                <span>访问密码</span>
                <input
                  aria-label="访问密码"
                  autoComplete="new-password"
                  type="password"
                  value={password}
                  disabled={remove || !!busy}
                  maxLength={128}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={link?.hasPassword ? '留空保留原密码' : '可选，留空则持链接可见'}
                />
              </label>
              {link?.hasPassword && (
                <label className="pub-remove">
                  <input
                    type="checkbox"
                    checked={remove}
                    disabled={!!busy}
                    onChange={(e) => {
                      setRemove(e.target.checked)
                      setPassword('')
                    }}
                  />
                  更新时移除原密码
                </label>
              )}
              {page.rich && (
                <div className="pub-choice">
                  <label>
                    <input
                      type="checkbox"
                      className="pub-interactive"
                      checked={interactive}
                      disabled={!!busy}
                      onChange={(e) => {
                        setInteractive(e.target.checked)
                        setNotice('')
                        setError('')
                      }}
                    />
                    {isHTML(path) ? '保留网页交互' : '包含内嵌交互演示'}
                    <small>{isHTML(path) ? '独立 HTML' : page.demos + ' 段'}</small>
                  </label>
                  {interactive ? (
                    <p className="pub-alert">
                      将分享{standalone ? '整页' : '演示'}
                      源码，可能包含隐藏数据。外部脚本、联网和其他本地文件不可用。
                    </p>
                  ) : (
                    <p>
                      {page.html ? '默认只分享静态内容。' : '本篇只有交互内容，勾选后才能发布。'}
                      {link && '更新将移除原网页中的交互。'}
                    </p>
                  )}
                </div>
              )}
              <div className="pub-scope">
                <div>
                  <button disabled={!!busy || !selected?.html} onClick={() => go('preview')}>
                    <ShieldCheck />
                    {interactive ? '预览内容' : '预览本篇'}
                    {!standalone && ' · ' + page.count + ' 张图片'}
                    <ChevronRight />
                  </button>
                  <button
                    title="重新读取本地文件"
                    aria-label="重新读取本地文件"
                    disabled={!!busy}
                    onClick={() => {
                      setNotice('')
                      reload((x) => x + 1)
                    }}
                  >
                    <RefreshCw />
                  </button>
                </div>
                {!standalone && (
                  <p>
                    {page.formulas > 0 && page.formulas + ' 个公式 · '}
                    {page.charts > 0 && page.charts + ' 张图表 · '}
                    批注和复习数据留在本机。
                  </p>
                )}
                {!standalone && page.missing > 0 && (
                  <p className="pub-alert">
                    有 {page.missing} 处图片无法分享。请检查缺图、外部地址、格式或大小，单张限 8
                    MB。
                  </p>
                )}
                {((!standalone && (isHTML(path) || page.removed)) || page.redacted) && (
                  <p>已简化或略去部分内容。</p>
                )}
              </div>
            </>
          ) : (
            <div className="pub-scope">{problem || '正在本机准备预览…'}</div>
          )}
          <p className="pub-destination">
            发布到 {base}
            {link ? ' · 更新会重算有效期' : ''}
          </p>
          <div className="pub-footer">
            <button className="pub-list" disabled={!!busy || !ready} onClick={list}>
              已分享
              <ChevronRight />
            </button>
            <button
              className="pub-primary"
              disabled={!!busy || !ready || !selected?.html || !title.trim()}
              onClick={publish}
            >
              {link ? '更新原链接' : '创建链接'}
            </button>
          </div>
        </>
      )}
      {mode === 'settings' && (
        <>
          <label>
            服务地址
            <input
              aria-label="服务地址"
              value={address}
              spellCheck={false}
              autoComplete="off"
              disabled={!!busy}
              onChange={(e) => setAddress(e.target.value)}
            />
          </label>
          <label>
            发布令牌
            <input
              aria-label="发布令牌"
              type="password"
              value={token}
              autoComplete="new-password"
              disabled={!!busy}
              placeholder="留空沿用该地址的令牌"
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
          <p>令牌按服务地址保存在 Mac 钥匙串中。仅向你信任的服务发布笔记。</p>
          <div className="pub-footer">
            <button disabled={!!busy || address !== base || !!token} onClick={() => go('clear')}>
              移除本机令牌
            </button>
            <button
              className="pub-primary"
              disabled={!!busy || !address.trim()}
              onClick={() => configure()}
            >
              保存设置
            </button>
          </div>
        </>
      )}
      {mode === 'clear' && (
        <>
          <p>移除 {base} 的发布令牌后，需要重新填写才能管理网页。已发布的链接仍然有效。</p>
          <div className="pub-footer">
            <button onClick={() => go('settings')}>取消</button>
            <button className="pub-confirm" disabled={!!busy} onClick={() => configure(true)}>
              确认移除
            </button>
          </div>
        </>
      )}
      {mode === 'preview' && selected && <SharePreview preview={selected.preview} title={title} />}
      {mode === 'list' && (
        <div className="pub-entries">
          {!entries.length && <p>这个服务下还没有分享。</p>}
          {entries.map((item) => (
            <div key={item.id}>
              <div>
                <strong className="truncate" title={item.title}>
                  {item.title}
                </strong>
                <p>
                  {item.hasPassword && <LockKeyhole />}
                  {item.id === link?.id ? '本篇 · ' : ''}
                  {until(item)}
                </p>
              </div>
              {actions(item)}
            </div>
          ))}
        </div>
      )}
      {mode === 'qr' && target && (
        <div className="pub-qr">
          <strong>{target.title}</strong>
          <img alt="网页链接二维码" src={qr} />
          <p>
            {target.hasPassword ? '扫码后需输入访问密码' : '持链接可见'} · {until(target)}
          </p>
        </div>
      )}
      {mode === 'revoke' && target && (
        <>
          <strong>撤销「{target.title}」的分享？</strong>
          <p>原链接和二维码将失效。本地笔记不会改变。</p>
          <div className="pub-footer">
            <button disabled={!!busy} onClick={() => go(back)}>
              取消
            </button>
            <button
              className="pub-confirm"
              disabled={!!busy}
              onClick={() =>
                void run('正在撤销', async () => {
                  await call('delete', { shareId: target.id })
                  if (target.id === link?.id) {
                    restoreLink(undefined)
                    setInteractive(false)
                  }
                  setEntries(entries.filter((x) => x.id !== target.id))
                  go(back)
                  setNotice('已撤销分享')
                })
              }
            >
              确认撤销
            </button>
          </div>
        </>
      )}
      {(busy || notice || error) && (
        <div className={'pub-status' + (error ? ' pub-alert' : '')} role="status">
          {error || busy || (
            <>
              <Check />
              {notice}
            </>
          )}
        </div>
      )}
    </dialog>
  )
}
