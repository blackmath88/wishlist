import { Effect } from 'effect'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'

import { seeds } from './domain.ts'
import { assets, handle } from './handler.ts'
const dir = new URL('../.local/', import.meta.url)
await mkdir(dir, { mode: 0o700, recursive: true })
const db = new DatabaseSync(new URL('wishlist.sqlite', dir))
db.exec(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'))
db.exec('CREATE TABLE IF NOT EXISTS local_setup(id INTEGER PRIMARY KEY)')
if (!db.prepare('SELECT 1 FROM local_setup WHERE id=1').get()) {
  db.exec('BEGIN')
  try {
    for (const { id, archived: _archived, ...data } of seeds)
      db.prepare('INSERT INTO wishes(id,data) VALUES (?,?)').run(
        id,
        JSON.stringify(data),
      )
    db.exec('INSERT INTO local_setup VALUES(1);COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
const bind = (sql, args = []) => ({
  bind: (...values) => bind(sql, values),
  first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }),
  run: async () => db.prepare(sql).run(...args),
})
const store = { prepare: sql => bind(sql) }
const port = Number(process.env.WISHLIST_PORT ?? 4336),
  origin = 'http://127.0.0.1:' + port
const login = { ticket: randomBytes(32).toString('hex') }
const cookie = randomBytes(32).toString('hex')
const equal = (a, b) =>
  a?.length === b.length &&
  /^[0-9a-f]+$/.test(a) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b))
const server = http.createServer(async (req, res) => {
  try {
    if (req.headers.host !== '127.0.0.1:' + port) {
      res.writeHead(403).end()
      return
    }
    const url = new URL(req.url, origin)
    if (url.origin !== origin) {
      res.writeHead(403).end()
      return
    }
    if (
      req.method === 'GET' &&
      url.pathname === '/local/signin' &&
      login.ticket &&
      equal(url.searchParams.get('ticket'), login.ticket)
    ) {
      login.ticket = ''
      res
        .writeHead(303, {
          location: '/owner',
          'set-cookie':
            'wunschki=' + cookie + '; Path=/owner; HttpOnly; SameSite=Strict',
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
        })
        .end()
      return
    }
    if (req.method === 'GET' && assets.has(url.pathname)) {
      const ext = url.pathname.split('.').at(-1)
      res.setHeader(
        'content-type',
        { css: 'text/css', svg: 'image/svg+xml', js: 'text/javascript' }[ext],
      )
      res.end(
        await readFile(new URL('../public' + url.pathname, import.meta.url)),
      )
      return
    }
    const hasBody = !['GET', 'HEAD'].includes(req.method)
    const init = {
      method: req.method,
      headers: req.headers,
      ...(hasBody ? { body: req, duplex: 'half' } : {}),
    }
    const response = await Effect.runPromise(
      handle(new Request(url, init), store, async () =>
        equal(
          /(?:^|; )wunschki=([0-9a-f]+)/.exec(req.headers.cookie ?? '')?.[1],
          cookie,
        ),
      ),
    )
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(await response.text())
  } catch {
    res.writeHead(500).end('Liste nicht verfügbar.')
  }
})
server.listen(port, '127.0.0.1', async () => {
  await writeFile(
    new URL('owner-link.txt', dir),
    origin + '/local/signin?ticket=' + login.ticket + '\n',
    { mode: 0o600 },
  )
  console.log(
    'Wünschki ready at ' +
      origin +
      '. Open the one-time owner link in .local/owner-link.txt.',
  )
})
