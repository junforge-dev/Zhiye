const test = require('node:test'),
  assert = require('node:assert/strict'),
  { randomBytes } = require('node:crypto'),
  { once } = require('node:events')
const { DatabaseSync } = require('node:sqlite')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const start = require('./server')
const data =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kN5kAAAAASUVORK5CYII='
const draft = {
  title: '测试',
  html: '<h1>测试</h1><p>只公开这一篇。</p><img src="assets/1.png">',
  assets: [{ name: '1.png', data }],
}
test('sharing lifecycle', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zy-')),
    dbPath = path.join(dir, 'test.db'),
    token = randomBytes(32).toString('hex')
  const server = start({ base: 'https://example.com', token, dbPath, port: 0 })
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  t.after(() => {
    server.close()
    fs.rmSync(dir, { recursive: true })
  })
  const get = (url, ops = {}) => fetch(base + url, ops)
  const api = (method = 'GET', id = '', draft) =>
    get('/api/shares' + (id ? '/' + id : ''), {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(draft),
    })
  let id, url
  await t.test(
    'restrict management and reject leaking paths, unreferenced assets and invalid images',
    async () => {
      for (const method of ['GET', 'POST', 'PUT', 'DELETE'])
        assert.equal((await get('/api/shares', { method })).status, 401)
      for (const change of [
        { html: '<p>ok</p>' },
        { html: '<img src="https://example.com/a.png">' },
        { assets: [{ name: '../1.png', data }] },
        { assets: [{ name: '1.png', data: 'AAAA' }] },
        { html: 'file:///Users/test/abc', assets: [] },
        { expiresInDays: -1 },
      ])
        assert.equal((await api('POST', '', { ...draft, ...change })).status, 400)
    },
  )
  await t.test(
    'static vector assets preserve labels, drop active content and follow access rules',
    async () => {
      const vector = (s) => ({
        title: '图',
        html: '<img src="assets/chart.svg">',
        assets: [{ name: 'chart.svg', data: Buffer.from(s).toString('base64') }],
      })
      for (const bad of [
        '<html><p>test</p></html>',
        '<svg><path></svg>',
        '<!DOCTYPE svg><svg><path/></svg>',
        '<svg><script>invalid</script></svg>',
      ]) {
        assert.equal((await api('POST', '', vector(bad))).status, 400)
      }
      const pic = vector(`<svg viewBox="0 0 760 315" onload="bad()">
      <!--private--><script>secret()</script><style>@import 'bad'</style>
      <foreignObject><p>private</p></foreignObject><image href="https://example.com"/>
      <path d="M0 0L10 10" stroke="url(https://example.com)"/>
      <text x="37" y="21" style="fill:#fed;stroke:url(https://example.com)">时间 &amp; 波形</text>
      <use href="#point"/><circle id="point" r="3"/>
    </svg>`)
      const created = await api('POST', '', pic)
      assert.equal(created.status, 201)
      const row = await created.json()
      const path = '/s/' + row.id + '/assets/chart.svg'
      const asset = await get(path)
      assert.equal(asset.status, 200)
      assert.match(asset.headers.get('content-type'), /^image\/svg\+xml/)
      assert.match(asset.headers.get('content-security-policy'), /sandbox; default-src 'none'/)
      const data = await asset.text()
      assert.match(data, /viewBox="0 0 760 315"/)
      assert.match(data, /时间 &amp; 波形/)
      assert.match(data, /href="#point"/)
      assert.doesNotMatch(data, /script|onload|example|private|secret|bad|foreignObject/)
      assert.equal((await api('PUT', row.id, { ...pic, password: 'pass' })).status, 200)
      assert.equal((await get(path)).status, 403)
      await api('DELETE', row.id)
      assert.equal((await get(path)).status, 404)
    },
  )
  await t.test('create, sanitize, escape and list metadata', async () => {
    const r = await api('POST', '', {
      ...draft,
      html:
        draft.html +
        '<script>window.bad=1</script><p id="theme" onclick="oops()">正文</p><a href="javascript:void(0)">链接</a>',
      expiresInDays: 7,
    })
    assert.equal(r.status, 201)
    const row = await r.json()
    id = row.id
    url = '/s/' + id + '/'
    assert.equal(row.url, 'https://example.com' + url)
    assert.ok(Date.parse(row.expiresAt) > Date.now())
    const read = await get(url),
      html = await read.text()
    assert.equal(read.status, 200)
    assert.match(read.headers.get('cache-control'), /no-store/)
    assert.doesNotMatch(html, /window.bad|onclick|javascript:/)
    assert.equal(html.match(/<h1\b[^>]*>/g).length, 1)
    const pic = await get(url + 'assets/1.png')
    assert.equal(pic.headers.get('content-type'), 'image/png')
    assert.equal(Buffer.from(await pic.arrayBuffer()).toString('base64'), data)
    assert.deepEqual((await (await api()).json()).shares, [row])
  })
  await t.test('update at stable URL and enforce password on HTML and images', async () => {
    const pass = 'sample-pass'
    const updated = await (await api('PUT', id, { ...draft, password: pass })).json()
    assert.equal(updated.id, id)
    assert.equal(updated.hasPassword, true)
    const r = await get(url)
    assert.equal(r.status, 401)
    assert.doesNotMatch(await r.text(), /只公开这一篇/)
    assert.equal((await get(url + 'assets/1.png')).status, 403)
    const unlock = (password) =>
      get(url + 'unlock', {
        method: 'POST',
        redirect: 'manual',
        body: new URLSearchParams({ password }),
      })
    assert.equal((await unlock('wrong')).status, 403)
    const ok = await unlock(pass)
    assert.equal(ok.status, 303)
    const cookie = ok.headers.get('set-cookie').split(';')[0]
    assert.match(ok.headers.get('set-cookie'), /Secure/)
    assert.match(ok.headers.get('set-cookie'), /HttpOnly/)
    assert.equal((await get(url + 'assets/1.png', { headers: { cookie } })).status, 200)
    assert.equal((await (await api('PUT', id, draft)).json()).hasPassword, true)
    await api('PUT', id, { ...draft, password: 'new' })
    assert.equal((await get(url, { headers: { cookie } })).status, 401)
    await api('PUT', id, { ...draft, password: '', assets: [], html: '<p>第二版</p>' })
    assert.match(await (await get(url)).text(), /第二版/)
    assert.equal((await get(url + 'assets/1.png')).status, 404)
  })
  await t.test(
    'rich content requires opt-in, excludes scripts from the article, and protects frames',
    async () => {
      const sample = {
        title: '公式和演示',
        html: '<span class="zy-math">x^2</span><div class="zy-math-block">a+b</div><pre class="zy-mermaid">graph LR\n A--&gt;B</pre><pre class="zy-demo" data-title="交互演示">&lt;script&gt;const marker=42&lt;/script&gt;</pre>',
        assets: [],
      }
      assert.equal((await api('POST', '', sample)).status, 400)
      const created = await api('POST', '', { ...sample, interactive: true })
      assert.equal(created.status, 201)
      const rich = await created.json(),
        path = '/s/' + rich.id + '/',
        frame = path + 'frames/0'
      const article = await (await get(path)).text()
      assert.match(article, /zy-math-block/)
      assert.match(article, /katex.min.js/)
      assert.match(article, /zy-mermaid/)
      assert.match(article, /data-views="/)
      assert.equal((article.match(/data:image\/svg\+xml;/g) || []).length, 4)
      assert.match(article, /https:\/\/github.com\/junforge-dev\/Zhiye"/)
      assert.match(article, /id="style-toggle"/)
      assert.doesNotMatch(article, /阅读约|mermaid-worker\.js/)
      assert.match(article, /data-frame="0"/)
      assert.doesNotMatch(article, /marker=42|查看源码/)
      assert.match(article, /data-title="交互演示"/)
      const visible = article.replace(/<[^>]*>/g, '')
      assert.doesNotMatch(visible, /graph LR|x\^2|marker=42/)
      assert.doesNotMatch(await (await get(frame + '?preview=1')).text(), /marker=42|<script>/)
      const f = await get(frame)
      assert.match(await f.text(), /<script>const marker=42<\/script>/)
      const csp = f.headers.get('content-security-policy')
      assert.match(csp, /sandbox allow-scripts;/)
      assert.match(csp, /connect-src 'none'/)
      assert.doesNotMatch(csp, /allow-same-origin/)
      assert.match(
        (await get(frame + '?preview=1')).headers.get('content-security-policy'),
        /script-src 'none'/,
      )
      assert.equal((await get(frame, { headers: { 'Sec-Fetch-Dest': 'document' } })).status, 403)
      await api('PUT', rich.id, { ...sample, interactive: true, password: 'test' })
      assert.equal((await get(frame)).status, 403)
      const locked = await get(path)
      assert.equal(locked.status, 401)
      assert.doesNotMatch(await locked.text(), /data-views=|graph LR|marker=42/)
      await api('PUT', rich.id, { ...draft, password: '' })
      assert.doesNotMatch(await (await get(path)).text(), /data-views=|graph LR/)
      assert.equal((await get(frame)).status, 404)
      await api('PUT', rich.id, { ...sample, interactive: true })
      await api('DELETE', rich.id)
      assert.equal((await get(frame)).status, 404)
      const db = new DatabaseSync(dbPath)
      assert.equal(db.prepare('SELECT count(*) AS n FROM frames').get().n, 0)
      db.close()
    },
  )
  await t.test('revoke and expire both article and asset', async () => {
    await api('PUT', id, draft)
    assert.equal((await api('DELETE', id)).status, 200)
    assert.equal((await get(url)).status, 404)
    assert.equal((await get(url + 'assets/1.png')).status, 404)
    assert.equal((await api('PUT', id, draft)).status, 404)
    const row = await (await api('POST', '', { ...draft, expiresInDays: 1 })).json()
    const db = new DatabaseSync(dbPath)
    db.exec("UPDATE shares SET expiresAt='2000-01-01T00:00:00.000Z'")
    assert.equal((await get('/s/' + row.id + '/')).status, 404)
    assert.equal((await get('/s/' + row.id + '/assets/1.png')).status, 404)
    assert.deepEqual((await (await api()).json()).shares, [])
    assert.equal(db.prepare('SELECT count(*) AS n FROM assets').get().n, 0)
    db.close()
  })
})
