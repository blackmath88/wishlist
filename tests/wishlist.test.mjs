import { Effect } from 'effect'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import { owner } from '../app/access.ts'
import { blank, validate } from '../app/domain.ts'
import { handle } from '../app/handler.ts'

const dir = mkdtempSync(join(tmpdir(), 'wunschki-test-')),
  path = join(dir, 'test.sqlite')
function open() {
  const db = new DatabaseSync(path)
  db.exec(readFileSync(new URL('../app/schema.sql', import.meta.url), 'utf8'))
  const bind = (sql, args = []) => ({
    bind: (...v) => bind(sql, v),
    first: async () => db.prepare(sql).get(...args),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
  })
  return { prepare: sql => bind(sql), close: () => db.close() }
}
const origin = 'https://wishlist.test'
test('independent owner and recipient requests, durable changes and revocation', async () => {
  let db = open()
  const call = (path, authorized, method = 'GET', data, headers = {}) =>
    Effect.runPromise(
      handle(
        new Request(origin + path, {
          method,
          headers: { origin, ...headers },
          ...(data ? { body: new URLSearchParams(data) } : {}),
        }),
        db,
        async () => authorized,
      ),
    )
  assert.equal((await call('/owner', false)).status, 403)
  assert.equal(
    (await call('/owner/new', false, 'POST', { title: 'Fake' })).status,
    403,
  )
  assert.equal(
    (
      await call('/owner/share/rotate', true, 'POST', undefined, {
        origin: 'https://elsewhere.test',
      })
    ).status,
    403,
  )
  const draft = {
    ...blank,
    title: 'Tea set',
    note: '<strong>Safe</strong>',
    price: '29',
  }
  const post = await call('/owner/new', true, 'POST', draft)
  assert.equal(post.status, 303)
  db.close()
  db = open()
  const manage = await (await call('/owner', true)).text()
  assert.match(manage, /Tea set/)
  assert.match(manage, /&lt;strong&gt;Safe&lt;\/strong&gt;/)
  const id = manage.match(/\/owner\/edit\/([a-f0-9-]+)/)[1]
  const rotate = async () => {
    const r = await call('/owner/share/rotate', true, 'POST')
    assert.equal(r.status, 200)
    return (await r.text()).match(/\/s\/[a-f0-9]{64}/)[0]
  }
  const link = await rotate()
  const family = await call(link, false)
  assert.equal(family.status, 200)
  assert.equal(family.headers.get('referrer-policy'), 'no-referrer')
  const html = await family.text()
  assert.match(html, /Tea set/)
  assert.doesNotMatch(html, /\/owner|Archivieren|Bearbeiten|Wunsch hinzufügen/)
  assert.equal((await call(link, false, 'POST')).status, 405)
  assert.equal(
    (await call('/owner/edit/' + id, false, 'POST', draft)).status,
    403,
  )
  const changed = await call('/owner/edit/' + id, true, 'POST', {
    ...draft,
    price: '35',
  })
  assert.equal(changed.status, 303)
  assert.match(await (await call(link, false)).text(), /35.00/)
  const invalid = await call('/owner/edit/' + id, true, 'POST', {
    ...draft,
    price: 'oops',
  })
  assert.equal(invalid.status, 422)
  assert.match(await invalid.text(), /oops/)
  await call('/owner/archive/' + id, true, 'POST')
  assert.doesNotMatch(await (await call(link, false)).text(), /Tea set/)
  await call('/owner/restore/' + id, true, 'POST')
  assert.match(await (await call(link, false)).text(), /Tea set/)
  const next = await rotate()
  assert.equal((await call(link, false)).status, 404)
  await call('/owner/share/revoke', true, 'POST')
  assert.equal((await call(next, false)).status, 404)
  assert.equal((await call('/owner/delete/' + id, true, 'POST')).status, 404)
  await call('/owner/archive/' + id, true, 'POST')
  await call('/owner/delete/' + id, true, 'POST')
  assert.doesNotMatch(
    await (await call('/owner?archiv=1', true)).text(),
    /Tea set/,
  )
  db.close()
})
test('unsafe links and money fail; link-only captures derive a title', () => {
  for (const provider of [
    'javascript:alert(1)',
    'data:text/html,Hi',
    'https://a:b@example.test',
    'https://example.test/cart',
  ])
    assert.throws(() => validate({ ...blank, title: 'Gift', provider }))
  assert.equal(
    validate({ ...blank, provider: 'https://example.test/item' }).title,
    'example.test',
  )
  assert.throws(() => validate({ ...blank, title: 'Gift', price: '-5' }))
})
test('cloud owner access fails closed on missing settings, email-only or malformed assertions', async () => {
  const env = {
    ACCESS_TEAM: 'sample',
    ACCESS_AUD: 'sample-aud',
    OWNER_EMAIL: 'test@example.test',
  }
  for (const headers of [
    {},
    { 'cf-access-authenticated-user-email': 'test@example.test' },
    { 'Cf-Access-Jwt-Assertion': 'invalid' },
  ])
    assert.equal(await owner(new Request(origin, { headers }), env), false)
  assert.equal(await owner(new Request(origin), {}), false)
})

test('signed business owner succeeds and incorrect signature, audience or expiry fail', async t => {
  const env = {
    ACCESS_TEAM: 'wunschki-test',
    ACCESS_AUD: 'test-wishlist',
    OWNER_EMAIL: 'owner@example.test',
  }
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )
  const jwk = {
    ...(await crypto.subtle.exportKey('jwk', pair.publicKey)),
    kid: 'fixture-key',
  }
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(
      url,
      'https://wunschki-test.cloudflareaccess.com/cdn-cgi/access/certs',
    )
    return Response.json({ keys: [jwk] })
  })
  const encode = o => Buffer.from(JSON.stringify(o)).toString('base64url')
  const positive = {
    iss: 'https://wunschki-test.cloudflareaccess.com',
    aud: [env.ACCESS_AUD],
    email: env.OWNER_EMAIL,
    exp: Date.now() / 1000 + 300,
  }
  async function sign(claims) {
    const data = encode({ alg: 'RS256', kid: jwk.kid }) + '.' + encode(claims)
    const sig = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      pair.privateKey,
      new TextEncoder().encode(data),
    )
    return data + '.' + Buffer.from(sig).toString('base64url')
  }
  const check = token =>
    owner(
      new Request(origin, { headers: { 'Cf-Access-Jwt-Assertion': token } }),
      env,
    )
  assert.equal(await check(await sign(positive)), true)
  assert.equal(
    await check(await sign({ ...positive, email: 'other@example.test' })),
    false,
  )
  assert.equal(await check(await sign({ ...positive, aud: ['other'] })), false)
  assert.equal(
    await check(await sign({ ...positive, exp: Date.now() / 1000 - 1 })),
    false,
  )
  const valid = await sign(positive)
  assert.equal(
    await check(valid.slice(0, valid.lastIndexOf('.') + 1) + 'AA'),
    false,
  )
  assert.equal(fetch.mock.callCount(), 1)
})

test('uploaded PNG survives a family read and an owner may remove it', async () => {
  const db = open()
  const write = async (path, form) =>
    Effect.runPromise(
      handle(
        new Request(origin + path, {
          method: 'POST',
          headers: { origin },
          body: form,
        }),
        db,
        async () => true,
      ),
    )
  const form = new FormData()
  for (const [k, v] of Object.entries({ ...blank, title: 'Blumen' }))
    if (k !== 'favorite') form.set(k, v)
  const source =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/bLkAAAAASUVORK5CYII='
  form.set(
    'photo',
    new Blob([Buffer.from(source, 'base64')], { type: 'image/png' }),
    'blume.png',
  )
  assert.equal((await write('/owner/new', form)).status, 303)
  const row = await db
    .prepare('SELECT id FROM wishes WHERE data LIKE ?')
    .bind('%Blumen%')
    .first()
  const rotated = await write('/owner/share/rotate', new FormData())
  const link = (await rotated.text()).match(/\/s\/[a-f0-9]{64}/)[0]
  const family = async () =>
    await (
      await Effect.runPromise(
        handle(new Request(origin + link), db, async () => false),
      )
    ).text()
  assert.match(await family(), /data:image\/png;base64,/)
  form.delete('photo')
  form.set('removePhoto', 'on')
  assert.equal((await write('/owner/edit/' + row.id, form)).status, 303)
  assert.doesNotMatch(await family(), /data:image\/png;base64,/)
  form.set(
    'photo',
    new Blob(['<svg></svg>'], { type: 'image/png' }),
    'fake.png',
  )
  assert.equal((await write('/owner/edit/' + row.id, form)).status, 422)
  db.close()
})

test('family share is read-only: no mutation affordance, every write rejected even when carrying the share token', async () => {
  const db = open()
  const call = (path, authorized, method = 'GET', data, headers = {}) =>
    Effect.runPromise(
      handle(
        new Request(origin + path, {
          method,
          headers: { origin, ...headers },
          ...(data ? { body: new URLSearchParams(data) } : {}),
        }),
        db,
        async () => authorized,
      ),
    )
  const snapshot = async () =>
    JSON.stringify([
      (
        await db
          .prepare('SELECT id,data,archived FROM wishes ORDER BY seq')
          .all()
      ).results,
      await db.prepare('SELECT hash FROM sharing').all(),
    ])
  assert.equal(
    (await call('/owner/new', true, 'POST', { ...blank, title: 'Kerze' }))
      .status,
    303,
  )
  const id = (await (await call('/owner', true)).text()).match(
    /\/owner\/edit\/([a-f0-9-]+)/,
  )[1]
  const link = (
    await (await call('/owner/share/rotate', true, 'POST')).text()
  ).match(/\/s\/[a-f0-9]{64}/)[0]
  const token = link.slice(3)

  // The rendered family page offers no write path at all.
  for (const path of [link, link + '?kategorie=Sachen']) {
    const html = await (await call(path, false)).text()
    assert.match(html, /Kerze/)
    assert.doesNotMatch(
      html,
      /<form|method="post"|\/owner|<input|<textarea|<select/i,
    )
  }

  const before = await snapshot()
  // Non-GET methods on the share path itself.
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
    assert.equal((await call(link, false, method, { title: 'x' })).status, 405)
  // Nothing hangs below the share path.
  for (const suffix of ['/edit', '/new', '/archive/' + id, '/share/revoke'])
    assert.equal(
      (await call(link + suffix, false, 'POST', { title: 'x' })).status,
      404,
    )
  // Every owner mutation route, unauthenticated but presenting the token
  // in every place a confused handler could read it.
  const carriers = [
    {},
    { referer: origin + link },
    { cookie: 'wunschki=' + token },
    { authorization: 'Bearer ' + token },
  ]
  const writes = [
    '/owner/new',
    '/owner/edit/' + id,
    '/owner/archive/' + id,
    '/owner/restore/' + id,
    '/owner/delete/' + id,
    '/owner/share/rotate',
    '/owner/share/revoke',
  ]
  for (const path of writes)
    for (const headers of carriers)
      for (const q of ['', '?token=' + token, '?s=' + token]) {
        const r = await call(
          path + q,
          false,
          'POST',
          { ...blank, title: 'Hijack', token },
          headers,
        )
        assert.equal(r.status, 403, path + q + ' ' + JSON.stringify(headers))
      }
  // Owner reads are also closed to a share-token holder.
  for (const path of [
    '/owner',
    '/owner/share',
    '/owner/new',
    '/owner/edit/' + id,
  ])
    assert.equal(
      (await call(path, false, 'GET', undefined, { referer: origin + link }))
        .status,
      403,
    )
  assert.equal(await snapshot(), before)
  assert.equal((await call(link, false)).status, 200)
  db.close()
})

test('revocation: a revoked or replaced share link stops resolving and is never resurrected', async () => {
  const db = open()
  const call = (path, authorized, method = 'GET') =>
    Effect.runPromise(
      handle(
        new Request(origin + path, { method, headers: { origin } }),
        db,
        async () => authorized,
      ),
    )
  const rotate = async () =>
    (await (await call('/owner/share/rotate', true, 'POST')).text()).match(
      /\/s\/[a-f0-9]{64}/,
    )[0]
  const revoke = async () =>
    assert.equal((await call('/owner/share/revoke', true, 'POST')).status, 303)
  const resolves = async link => (await call(link, false)).status

  const first = await rotate()
  assert.equal(await resolves(first), 200)
  await revoke()
  for (const path of [first, first + '?kategorie=Sachen']) {
    const r = await call(path, false)
    assert.equal(r.status, 404)
    const html = await r.text()
    assert.match(html, /Dieser Link ist nicht verfügbar/)
    assert.doesNotMatch(html, /<article/)
  }
  // The owner page reports no active link after revocation.
  assert.doesNotMatch(
    await (await call('/owner/share', true)).text(),
    /Ein Familienlink ist aktiv/,
  )
  // Revoking twice is harmless; the stored digest is empty and nothing matches it.
  await revoke()
  assert.equal(await resolves(first), 404)
  assert.equal(await resolves('/s/' + '0'.repeat(64)), 404)
  // A new link works, the revoked one stays dead, and replacement kills the predecessor.
  const second = await rotate()
  assert.equal(await resolves(second), 200)
  assert.equal(await resolves(first), 404)
  const third = await rotate()
  assert.equal(await resolves(second), 404)
  assert.equal(await resolves(third), 200)
  assert.equal(await resolves(third.toUpperCase().replace('/S/', '/s/')), 404)
  await revoke()
  assert.equal(await resolves(third), 404)
  db.close()
})

test('owner documents allow same-origin form posts; token-bearing pages send no referrer', async () => {
  const db = open()
  const call = (path, authorized, method = 'GET', headers = { origin }) =>
    Effect.runPromise(
      handle(
        new Request(origin + path, { method, headers }),
        db,
        async () => authorized,
      ),
    )
  // Chromium sends `Origin: null` on form POSTs from a `no-referrer` document,
  // which the exact-Origin check rejects. Owner pages therefore use `same-origin`.
  for (const path of ['/owner', '/owner/new', '/owner/share'])
    assert.equal(
      (await call(path, true)).headers.get('referrer-policy'),
      'same-origin',
    )
  assert.equal(
    (await call('/owner/share/rotate', true, 'POST')).headers.get(
      'referrer-policy',
    ),
    'same-origin',
  )
  assert.equal(
    (await call('/owner/share/rotate', true, 'POST', { origin: 'null' }))
      .status,
    403,
  )
  const link = (
    await (await call('/owner/share/rotate', true, 'POST')).text()
  ).match(/\/s\/[a-f0-9]{64}/)[0]
  assert.equal(
    (await call(link, false)).headers.get('referrer-policy'),
    'no-referrer',
  )
  assert.equal(
    (await call('/s/' + 'f'.repeat(64), false)).headers.get('referrer-policy'),
    'no-referrer',
  )
  db.close()
})
