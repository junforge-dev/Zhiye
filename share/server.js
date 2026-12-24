'use strict'
const express = require('express'),
  clean = require('sanitize-html'),
  { rateLimit } = require('express-rate-limit')
const { DatabaseSync } = require('node:sqlite')
const { randomBytes, timingSafeEqual, scrypt, createHash, createHmac } = require('node:crypto')
const { promisify } = require('node:util')
const fs = require('node:fs'),
  path = require('node:path')
const { shareVector } = require(
  fs.existsSync(path.join(__dirname, 'shareVector.mts'))
    ? './shareVector.mts'
    : '../src/shareVector.mts',
)
const view = require('./view')
const frame = require('./frame')
const rand = (n = 16) => randomBytes(n).toString('base64url')
const sum = (s) => createHash('sha256').update(s).digest()
const equal = (a, b) => timingSafeEqual(sum(a), sum(b))
const derive = async (s, salt) =>
  (
    await promisify(scrypt)(s, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
  ).toString('hex')
function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(Error(message), { status, publicMessage: message })
}
const types = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}
function unpack(assets = []) {
  check(Array.isArray(assets) && assets.length <= 200, '图片数量超限')
  const files = new Map()
  for (const a of assets) {
    check(
      typeof a?.name === 'string' &&
        /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,126}\.(png|jpe?g|gif|webp|svg)$/i.test(a.name) &&
        !files.has(a.name),
      '图片名称无效或重复',
    )
    check(typeof a.data === 'string' && a.data.length <= 11184812, '图片过大')
    let b = Buffer.from(a.data, 'base64')
    const mime = types[a.name.split('.').pop().toLowerCase()]
    const magic = b.subarray(0, 12).toString('hex')
    check(
      b.length > 12 &&
        b.length <= 8388608 &&
        b.toString('base64') === a.data &&
        {
          'image/svg+xml': true,
          'image/png': magic.startsWith('89504e470d0a1a0a'),
          'image/jpeg': magic.startsWith('ffd8ff'),
          'image/gif': /^47494638(37|39)61/.test(magic),
          'image/webp': /^52494646........57454250/.test(magic),
        }[mime],
      '图片格式不匹配或超过 8 MiB',
    )
    if (mime === 'image/svg+xml') {
      try {
        b = Buffer.from(shareVector(new TextDecoder('utf-8', { fatal: true }).decode(b)))
      } catch {
        check(false, 'SVG 图片无效或不支持')
      }
      check(b.length <= 8388608, 'SVG 图片超过 8 MiB')
    }
    files.set(a.name, { b, mime })
  }
  return files
}
function prepare(body, files) {
  check(
    typeof body === 'string' && body.trim() && Buffer.byteLength(body) <= 4 * 1024 * 1024,
    '正文为空或超过 4 MiB',
  )
  const used = new Set()
  let missing = false
  const html = clean(body, {
    allowedTags:
      'p div span section article header footer main aside h1 h2 h3 h4 h5 h6 em b strong mark small s del ins u i sub sup kbd samp pre code ul ol li dl dt dd blockquote q a hr br img table caption colgroup col th td thead tfoot tr tbody figure figcaption details summary time abbr ruby rt rp wbr'.split(
        ' ',
      ),
    allowedAttributes: {
      a: ['href', 'rel', 'target'],
      img: ['src', 'alt', 'loading'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
      ol: ['start'],
      code: ['class'],
      span: ['class'],
      div: ['class'],
      pre: ['class', 'data-title'],
      details: ['open'],
    },
    allowedClasses: {
      code: ['language-*', 'hljs'],
      span: ['hljs-*', 'zy-math'],
      div: ['zy-math-block'],
      pre: ['zy-mermaid', 'zy-demo', 'zy-html'],
    },
    allowedSchemes: ['http', 'https'],
    allowProtocolRelative: false,
    nonTextTags: [
      'script',
      'style',
      'textarea',
      'option',
      'iframe',
      'object',
      'template',
      'svg',
      'math',
      'noscript',
    ],
    nestingLimit: 80,
    parseStyleAttributes: false,
    transformTags: {
      pre: (tagName, a) => {
        const attribs = {}
        if (['zy-mermaid', 'zy-demo', 'zy-html'].includes(a.class)) attribs.class = a.class
        if (a.class === 'zy-demo' && a['data-title'])
          attribs['data-title'] = a['data-title'].trim().slice(0, 120)
        return { tagName, attribs }
      },
      a: (tagName, a) =>
        /^https?:\/\//i.test(a.href || '')
          ? {
              tagName,
              attribs: { href: a.href, rel: 'noopener noreferrer nofollow', target: '_blank' },
            }
          : { tagName: 'span', attribs: {} },
      img: (tagName, a) => {
        const name = a.src?.startsWith('assets/') ? a.src.slice(7) : ''
        if (!files.has(name)) {
          missing = true
          return { tagName: 'span', attribs: {} }
        }
        used.add(name)
        return { tagName, attribs: { src: a.src, alt: a.alt || '', loading: 'lazy' } }
      },
    },
  })
  check(!missing, '存在未打包的图片，请检查资源')
  check(
    html.trim() && !/(?:file|paperres|paperdemo):\/\/|\/Users\/[^/\s<>]+\//i.test(html),
    '正文为空或含本机路径',
  )
  check(used.size === files.size, '存在正文未引用的附件')
  return html
}
function start({ base, token, dbPath, port }) {
  process.umask(0o077)
  if (
    !token ||
    token.length < 32 ||
    !base ||
    new URL(base).origin !== base ||
    !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)
  )
    throw Error('请配置服务地址和发布令牌')
  const db = new DatabaseSync(dbPath)
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA journal_mode=DELETE;
 CREATE TABLE IF NOT EXISTS shares(id TEXT PRIMARY KEY,title TEXT,html TEXT,createdAt TEXT,updatedAt TEXT,expiresAt TEXT,salt TEXT,hash TEXT);
 CREATE TABLE IF NOT EXISTS frames(id TEXT REFERENCES shares ON DELETE CASCADE,idx INTEGER,kind TEXT,source TEXT,PRIMARY KEY(id,idx));
 CREATE TABLE IF NOT EXISTS assets(id TEXT REFERENCES shares ON DELETE CASCADE,name TEXT,mime TEXT,data BLOB,PRIMARY KEY(id,name));`)
  const find = db.prepare('SELECT * FROM shares WHERE id=?')
  const remove = db.prepare('DELETE FROM shares WHERE id=?')
  const insert = db.prepare('INSERT INTO shares VALUES(?,?,?,?,?,?,?,?)')
  const attach = db.prepare('INSERT INTO assets VALUES(?,?,?,?)')
  const addFrame = db.prepare('INSERT INTO frames VALUES(?,?,?,?)')
  const getFrame = db.prepare('SELECT kind,source FROM frames WHERE id=? AND idx=?')
  const charts = require('./charts')()
  const purge = () => {
    charts.purge(new Date().toISOString())
    db.prepare('DELETE FROM shares WHERE expiresAt IS NOT NULL AND expiresAt<=?').run(
      new Date().toISOString(),
    )
  }
  purge()
  const timer = setInterval(purge, 60000)
  timer.unref()
  const app = express()
  app.disable('x-powered-by')
  app.disable('etag')
  if (base.startsWith('https:')) app.set('trust proxy', 'loopback')
  const dto = ({ id, title, createdAt, updatedAt, expiresAt, hash }) => ({
    id,
    title,
    createdAt,
    updatedAt,
    expiresAt,
    hasPassword: !!hash,
    url: base + '/s/' + id + '/',
  })
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy':
        "default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; worker-src 'self'; script-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
    })
    next()
  })
  const limiter = (windowMs, limit) =>
    rateLimit({
      windowMs,
      limit,
      legacyHeaders: false,
      standardHeaders: true,
      handler: (req, res) => res.status(429).json({ error: '操作过于频繁，请稍后再试' }),
    })
  app.use(
    '/api',
    limiter(60000, 120),
    (req, res, next) => {
      check(equal(req.get('authorization') || '', 'Bearer ' + token), '发布令牌无效', 401)
      next()
    },
    express.json({ limit: '32mb', inflate: false }),
  )
  app.get('/api/shares', (req, res) => {
    purge()
    res.json({
      shares: db
        .prepare(
          'SELECT id,title,createdAt,updatedAt,expiresAt,hash FROM shares ORDER BY updatedAt DESC',
        )
        .all()
        .map(dto),
    })
  })
  async function save(req, res) {
    const old = req.params.id ? find.get(req.params.id) : undefined
    check(
      !req.params.id || (old && (!old.expiresAt || Date.parse(old.expiresAt) > Date.now())),
      '分享不存在或已过期',
      404,
    )
    const { title, html, assets, expiresInDays: days = 0, password } = req.body || {}
    check(
      typeof title === 'string' &&
        title.trim() &&
        title.length <= 256 &&
        !/\/Users\/|file:\/\//i.test(title),
      '标题无效',
    )
    check([0, 1, 7, 30].includes(days), '有效期无效')
    check(
      password === undefined || (typeof password === 'string' && password.length <= 128),
      '密码长度超限',
    )
    const files = unpack(assets),
      { body: safe, frames } = frame.split(prepare(html, files), req.body.interactive, check)
    let { hash = null, salt = null } = old || {}
    if (password !== undefined) {
      salt = password ? rand() : null
      hash = password ? await derive(password, salt) : null
    }
    const id = old?.id || rand(),
      now = new Date().toISOString(),
      exp = days ? new Date(Date.now() + days * 86400000).toISOString() : null
    if (old)
      check(
        find.get(id)?.updatedAt === old.updatedAt &&
          (!old.expiresAt || Date.parse(old.expiresAt) > Date.now()),
        '分享已更改，请刷新后重试',
        409,
      )
    db.exec('BEGIN IMMEDIATE')
    try {
      if (old) remove.run(id)
      insert.run(id, title.trim(), safe, old?.createdAt || now, now, exp, salt, hash)
      frames.forEach(({ kind, source }, idx) => addFrame.run(id, idx, kind, source))
      for (const [name, f] of files) attach.run(id, name, f.mime, f.b)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    const saved = find.get(id)
    charts.forget(id)
    charts.get(saved)
    res.status(old ? 200 : 201).json(dto(saved))
  }
  app.post('/api/shares', save)
  app.put('/api/shares/:id', save)
  app.delete('/api/shares/:id', (req, res) => {
    remove.run(req.params.id)
    charts.forget(req.params.id)
    res.json({ ok: true })
  })
  app.use('/zhiye-ui/reader', (req, res, next) => {
    res.set('Cache-Control', 'public, max-age=3600')
    if (req.path === '/mermaid-worker.js')
      res.set(
        'Content-Security-Policy',
        "default-src 'none'; connect-src 'none'; script-src 'none'",
      )
    next()
  })
  app.use(
    '/zhiye-ui',
    express.static(path.join(__dirname, 'public'), {
      index: false,
      cacheControl: false,
      etag: false,
    }),
  )
  app.get('/robots.txt', (req, res) => res.type('txt').send('User-agent: *\nDisallow: /\n'))
  app.get('/healthz', (req, res) => res.json({ ok: true }))
  function load(req, res, next) {
    const row = find.get(req.params.id)
    if (!row || (row.expiresAt && Date.parse(row.expiresAt) <= Date.now()))
      return res.status(404).send(view.gone())
    res.locals.row = row
    next()
  }
  const session = (row, until) =>
    createHmac('sha256', token).update([row.id, row.hash, until].join('|')).digest('hex')
  const authorized = (req, row) => {
    if (!row.hash) return true
    const [until, sig] =
      (req.headers.cookie || '').match(/(?:^|;\s*)zy_session=(\d+)\.([a-f0-9]+)/)?.slice(1) || []
    return Number(until) > Date.now() && equal(sig, session(row, until))
  }
  app.post(
    '/s/:id/unlock',
    limiter(600000, 12),
    load,
    express.urlencoded({ extended: false, limit: '2kb' }),
    async (req, res) => {
      const row = res.locals.row
      check(!req.get('origin') || req.get('origin') === base, '请求来源无效', 403)
      const pass = req.body?.password
      if (!row.hash) return res.redirect(303, '/s/' + row.id + '/')
      if (
        typeof pass !== 'string' ||
        pass.length > 128 ||
        !equal(await derive(pass, row.salt), row.hash)
      )
        return res.set('Referrer-Policy', 'strict-origin').status(403).send(view.locked(true))
      const until = Date.now() + 3600000
      res.cookie('zy_session', until + '.' + session(row, until), {
        httpOnly: true,
        secure: base.startsWith('https:'),
        sameSite: 'lax',
        maxAge: 3600000,
        path: '/s/' + row.id + '/',
      })
      res.redirect(303, '/s/' + row.id + '/')
    },
  )
  app.get('/s/:id/frames/:index', load, (req, res) => {
    const row = res.locals.row
    if (!authorized(req, row)) return res.sendStatus(403)
    const f = /^\d{1,2}$/.test(req.params.index) && getFrame.get(row.id, Number(req.params.index))
    if (!f) return res.sendStatus(404)
    frame.respond(req, res, f, base)
  })
  app.get('/s/:id/assets/:name', load, (req, res) => {
    const row = res.locals.row
    if (!authorized(req, row)) return res.sendStatus(403)
    const file = db
      .prepare('SELECT mime,data FROM assets WHERE id=? AND name=?')
      .get(row.id, req.params.name)
    if (!file) return res.sendStatus(404)
    if (file.mime === 'image/svg+xml') {
      res.set(
        'Content-Security-Policy',
        "sandbox; default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      )
    }
    res.type(file.mime).send(Buffer.from(file.data))
  })
  app.get('/s/:id', load, async (req, res) => {
    const row = res.locals.row
    if (!req.path.endsWith('/')) return res.redirect(302, '/s/' + row.id + '/')
    if (!authorized(req, row))
      return res.set('Referrer-Policy', 'strict-origin').status(401).send(view.locked(false))
    if (row.html.includes('data-frame='))
      res.set(
        'Content-Security-Policy',
        res.get('Content-Security-Policy') + '; frame-src ' + base + '/s/' + row.id + '/frames/',
      )
    const task = charts.get(row)
    let drawings
    if (task) {
      // An existing link may be cold after deployment. Never hold the article
      // hostage to a complex chart or send a version revoked during rendering.
      let timer
      drawings = await Promise.race([
        task,
        new Promise((done) => {
          timer = setTimeout(() => done([]), 600)
        }),
      ])
      clearTimeout(timer)
      const latest = find.get(row.id)
      if (!latest || (latest.expiresAt && Date.parse(latest.expiresAt) <= Date.now()))
        return res.status(404).send(view.gone())
      if (latest.updatedAt !== row.updatedAt || !authorized(req, latest))
        return res.redirect(303, req.path)
    }
    res.send(view.article(row, drawings))
  })
  app.use((req, res) => res.status(404).send(view.gone()))
  app.use((e, req, res, next) => {
    if (res.headersSent) return next(e)
    const code = e.status || 500
    res.status(code).json({
      error:
        e.publicMessage ||
        (code === 413 ? '分享内容超过 32 MiB' : code >= 500 ? '服务暂不可用' : '请求格式不正确'),
    })
  })
  const server = app.listen(port, '127.0.0.1')
  server.on('close', () => {
    clearInterval(timer)
    db.close()
  })
  return server
}
module.exports = start
if (require.main === module)
  start({
    base: process.env.BASE_URL,
    token: fs.readFileSync(process.env.TOKEN_FILE, 'utf8').trim(),
    dbPath: process.env.DB_PATH,
    port: Number(process.env.PORT || 18765),
  })
