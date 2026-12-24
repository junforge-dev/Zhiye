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
    assert.equal(html.match(/<h1>/g).length, 1)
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
      get(url + 'unlock', { method: 'POST', redirect: 'manual', body: new URLSearchParams({ password }) })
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
