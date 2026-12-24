const { randomBytes } = require('node:crypto')
const start = require('./server')
const token = randomBytes(32).toString('hex')
const base = 'http://127.0.0.1:18765'
const server = start({ base, port: 18765, dbPath: ':memory:', token })
server.once('listening', async () => {
  const r = await fetch(base + '/api/shares', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(require('./sample')),
  })
  if (!r.ok) {
    server.close()
    throw Error('示例创建失败')
  }
  console.log('本机预览', (await r.json()).url)
})
