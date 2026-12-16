import { Clock, Effect } from 'effect'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { owner } from '../app/access.ts'
import { blank, validate } from '../app/domain.ts'
import { handle } from '../app/handler.ts'
import { fileStore } from '../app/local-storage.ts'
import { StorageError, decodeDocument, githubStore } from '../app/storage.ts'

test('unsafe links and money fail; link-only captures derive a title', () => {
  for (const provider of [
    'javascript:alert(1)',
    'data:text/html,Hi',
    'https://a:b@example.test',
    'https://example.test/cart',
  ])
    assert.throws(() => validate({ ...blank, title: 'Gift', provider }))
  assert.equal(validate({ ...blank, provider: 'https://example.test/item' }).title, 'example.test')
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

test('signed business owner succeeds and incorrect signature, audience or expiry fail', async (t) => {
  const env = {
    ACCESS_TEAM: 'wishlist-test',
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
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, 'https://wishlist-test.cloudflareaccess.com/cdn-cgi/access/certs')
    return Response.json({ keys: [jwk] })
  })
  const encode = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const positive = {
    iss: 'https://wishlist-test.cloudflareaccess.com',
    aud: [env.ACCESS_AUD],
    email: env.OWNER_EMAIL,
    exp: (await Effect.runPromise(Clock.currentTimeMillis)) / 1000 + 300,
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
  const check = (token) =>
    owner(new Request(origin, { headers: { 'Cf-Access-Jwt-Assertion': token } }), env)
  assert.equal(await check(await sign(positive)), true)
  assert.equal(await check(await sign({ ...positive, email: 'other@example.test' })), false)
  assert.equal(await check(await sign({ ...positive, aud: ['other'] })), false)
  assert.equal(
    await check(
      await sign({
        ...positive,
        exp: (await Effect.runPromise(Clock.currentTimeMillis)) / 1000 - 1,
      }),
    ),
    false,
  )
  const valid = await sign(positive)
  assert.equal(await check(valid.slice(0, valid.lastIndexOf('.') + 1) + 'AA'), false)
  assert.equal(fetch.mock.callCount(), 1)
})

const origin = 'https://wishlist.test'
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'wishlist-test-'))
  const path = join(dir, 'wishlist.json')
  await writeFile(path, JSON.stringify({ version: 1, wishes: [] }))
  const store = fileStore(path)
  const call = (path, authorized = false, method = 'GET', data, headers = {}) =>
    Effect.runPromise(
      handle(
        new Request(origin + path, {
          method,
          headers: { origin, ...headers },
          ...(data ? { body: new URLSearchParams(data) } : {}),
        }),
        store,
        async () => authorized,
      ),
    )
  const post = async (path, data = {}) =>
    call(path, true, 'POST', {
      ...data,
      revision: (await store.read()).revision,
    })
  return { store, call, post, path }
}
test('public root, authenticated CRUD survives reopen, archive/restore/delete, escaped public fields', async () => {
  const { store, call, post, path } = await fixture()
  assert.equal((await call('/')).status, 200)
  assert.equal((await call('/owner')).status, 403)
  assert.equal(
    (
      await post('/owner/new', {
        ...blank,
        title: 'Tea set',
        note: '<strong>safe</strong>',
        price: '29',
      })
    ).status,
    303,
  )
  const reopened = await fileStore(path).read()
  assert.equal(reopened.data.wishes.length, 1)
  const id = reopened.data.wishes[0].id
  const response = await call('/')
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow')
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  const html = await response.text()
  assert.match(html, /Tea set/)
  assert.match(html, /&lt;strong&gt;safe/)
  assert.doesNotMatch(html, /<form|<input|\/owner|revision|archived|GITHUB_TOKEN/)
  assert.equal(
    (
      await post('/owner/edit/' + id, {
        ...blank,
        title: 'Changed',
        price: '30',
      })
    ).status,
    303,
  )
  assert.match(await (await call('/')).text(), /Changed/)
  assert.equal((await post('/owner/archive/' + id)).status, 303)
  assert.doesNotMatch(await (await call('/')).text(), /Changed/)
  assert.match(await (await call('/owner?archiv=1', true)).text(), /Changed/)
  assert.equal((await post('/owner/restore/' + id)).status, 303)
  assert.match(await (await call('/')).text(), /Changed/)
  await post('/owner/archive/' + id)
  assert.equal((await post('/owner/delete/' + id)).status, 303)
  assert.equal((await store.read()).data.wishes.length, 0)
})
test('public mutations and unauthorized/cross-origin owner writes cannot change file', async () => {
  const { call, post, path, store } = await fixture()
  await post('/owner/new', { ...blank, title: 'Protected' })
  const before = await readFile(path, 'utf8'),
    id = (await store.read()).data.wishes[0].id
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
    assert.equal((await call('/', false, method)).status, 405)
  for (const route of [
    '/owner/new',
    ...['edit', 'archive', 'restore', 'delete'].map((x) => `/owner/${x}/${id}`),
  ]) {
    assert.equal((await call(route, false, 'POST', { ...blank, title: 'No' })).status, 403)
    assert.equal(
      (
        await call(
          route,
          true,
          'POST',
          { ...blank, title: 'No' },
          { origin: 'https://elsewhere.test' },
        )
      ).status,
      403,
    )
    assert.equal(
      (await call(route, true, 'POST', { ...blank, title: 'No' }, { origin: 'null' })).status,
      403,
    )
  }
  assert.equal(await readFile(path, 'utf8'), before)
})
test('retired share routes return 404 without writing', async () => {
  const { call, path } = await fixture(),
    before = await readFile(path, 'utf8')
  for (const route of [
    '/s/' + 'a'.repeat(64),
    '/owner/share',
    '/owner/share/rotate',
    '/owner/share/revoke',
  ])
    for (const method of ['GET', 'POST'])
      assert.equal((await call(route, true, method)).status, 404)
  assert.equal(await readFile(path, 'utf8'), before)
})
test('stale forms preserve draft, return 409 and cannot overwrite intervening edits', async () => {
  const { call, post, store, path } = await fixture()
  const revision = (await store.read()).revision
  await post('/owner/new', { ...blank, title: 'First' })
  const before = await readFile(path, 'utf8')
  const stale = await call('/owner/new', true, 'POST', {
    ...blank,
    title: 'Stale draft',
    revision,
  })
  assert.equal(stale.status, 409)
  assert.match(await stale.text(), /Stale draft|neu laden/)
  assert.equal(await readFile(path, 'utf8'), before)
  await assert.rejects(store.write({ version: 1, wishes: [] }, revision), {
    status: 409,
  })
})
test('parallel local writers: one wins, one conflict, valid JSON remains', async () => {
  const { store, path } = await fixture(),
    snapshot = await store.read()
  const writes = await Promise.allSettled([
    store.write(
      {
        version: 1,
        wishes: [{ ...blank, id: 'one', title: 'One', archived: false }],
      },
      snapshot.revision,
    ),
    fileStore(path).write(
      {
        version: 1,
        wishes: [{ ...blank, id: 'two', title: 'Two', archived: false }],
      },
      snapshot.revision,
    ),
  ])
  assert.equal(writes.filter((x) => x.status === 'fulfilled').length, 1)
  assert.equal((await store.read()).data.wishes.length, 1)
})
test('Effect document schema rejects unknown/private fields, versions, duplicates, images and oversized documents', () => {
  const w = { ...blank, id: 'wish', title: 'Wish', archived: false }
  for (const d of [
    { version: 2, wishes: [] },
    { version: 1, wishes: [{ ...w, privateNote: 'secret' }] },
    { version: 1, wishes: [{ ...w, photo: 'data:image/png;base64,AAA=' }] },
    { version: 1, wishes: [w, w] },
    { version: 1, wishes: [{ ...w, title: 'x'.repeat(300000) }] },
    { version: 1, wishes: [{ ...w, id: '../bad' }] },
  ])
    assert.throws(() => decodeDocument(JSON.stringify(d)))
  assert.throws(() => decodeDocument('{broken'))
})
test('read failures produce safe unavailable response, not empty list or upstream details', async () => {
  const { call, path } = await fixture()
  await writeFile(path, 'invalid secret sentinel')
  const response = await call('/')
  assert.equal(response.status, 503)
  assert.equal(response.headers.get('retry-after'), '60')
  assert.doesNotMatch(await response.text(), /sentinel|token|stack/)
})
test('invalid form retains input; uploads and oversized bodies rejected', async () => {
  const { call, store } = await fixture(),
    revision = (await store.read()).revision
  const bad = await call('/owner/new', true, 'POST', {
    ...blank,
    title: 'Keep me',
    price: 'wrong',
    revision,
  })
  assert.equal(bad.status, 422)
  assert.match(await bad.text(), /Keep me/)
  assert.equal(
    (
      await call('/owner/new', true, 'POST', {
        ...blank,
        title: 'Photo',
        photo: 'bytes',
        revision,
      })
    ).status,
    415,
  )
  assert.equal(
    (
      await call('/owner/new', true, 'POST', {
        title: 'x'.repeat(17000),
        revision,
      })
    ).status,
    413,
  )
})
test('owner documents retain browser-origin fix and revision fields', async () => {
  const { call } = await fixture()
  for (const path of ['/owner', '/owner/new'])
    assert.equal((await call(path, true)).headers.get('referrer-policy'), 'same-origin')
  assert.match(await (await call('/owner/new', true)).text(), /name="revision"/)
  assert.equal((await call('/')).headers.get('referrer-policy'), 'no-referrer')
})
const settings = {
  DATA_REPOSITORY: 'blackmath88/wishlist',
  DATA_BRANCH: 'wishlist-data',
  GITHUB_TOKEN: 'synthetic-secret',
}
const githubFile = (data, sha = 'a'.repeat(40)) =>
  Response.json({
    sha,
    encoding: 'base64',
    content: Buffer.from(JSON.stringify(data)).toString('base64'),
  })
test('GitHub adapter reads/writes UTF-8 with exact SHA/branch and server-only credential', async () => {
  const calls = []
  const data = {
    version: 1,
    wishes: [{ ...blank, id: 'wish', title: 'Tässli ✳', archived: false }],
  }
  const store = githubStore(settings, async (url, init) => {
    calls.push({ url, init })
    return init.method === 'PUT' ? Response.json({}) : githubFile(data)
  })
  const snapshot = await store.read()
  assert.equal(snapshot.data.wishes[0].title, 'Tässli ✳')
  await store.write(snapshot.data, snapshot.revision)
  const put = JSON.parse(calls[1].init.body)
  assert.equal(put.sha, 'a'.repeat(40))
  assert.equal(put.branch, 'wishlist-data')
  assert.deepEqual(JSON.parse(Buffer.from(put.content, 'base64').toString('utf8')), data)
  assert.equal(calls[0].init.headers.Authorization, 'Bearer synthetic-secret')
  assert.equal(calls[0].init.cache, 'no-store')
  assert.doesNotMatch(calls[1].init.body, /synthetic-secret/)
})
test('GitHub SHA conflict never retries or changes submitted revision', async () => {
  let writes = 0
  const store = githubStore(settings, async () => {
    writes++
    return new Response('', { status: 409 })
  })
  await assert.rejects(store.write({ version: 1, wishes: [] }, 'a'.repeat(40)), { status: 409 })
  assert.equal(writes, 1)
})
test('GitHub failure, invalid data, timeout and rate limits fail closed without retry storms', async () => {
  for (const send of [
    async () => new Response('', { status: 500 }),
    async () => new Response('{}'),
    async () => {
      throw Error('network secret')
    },
    async () => githubFile({ version: 7, wishes: [] }),
  ])
    await assert.rejects(githubStore(settings, send).read())
  let calls = 0
  const store = githubStore(settings, async () => {
    calls++
    return new Response('', { status: 429, headers: { 'retry-after': '120' } })
  })
  await assert.rejects(store.read(), StorageError)
  await assert.rejects(store.read(), StorageError)
  assert.equal(calls, 1)
})

test('public filtering preserves durable order within favorite priority', async () => {
  const { store, call } = await fixture()
  const snapshot = await store.read()
  await store.write(
    {
      version: 1,
      wishes: [
        { ...blank, id: 'first', title: 'First ordinary', archived: false },
        {
          ...blank,
          id: 'favorite-a',
          title: 'Favorite A',
          favorite: true,
          archived: false,
        },
        {
          ...blank,
          id: 'favorite-b',
          title: 'Favorite B',
          favorite: true,
          archived: false,
        },
        {
          ...blank,
          id: 'digital',
          title: 'Digital only',
          category: 'Digitales',
          archived: false,
        },
      ],
    },
    snapshot.revision,
  )
  const html = await (await call('/')).text()
  assert.ok(html.indexOf('Favorite A') < html.indexOf('Favorite B'))
  assert.ok(html.indexOf('Favorite B') < html.indexOf('First ordinary'))
  const filtered = await (await call('/?kategorie=Digitales')).text()
  assert.match(filtered, /Digital only/)
  assert.doesNotMatch(filtered, /First ordinary|Favorite A/)
  assert.equal((await call('/?kategorie=invalid')).status, 400)
})

test('Worker entry keeps credentials server-side and checks authentication before owner data access', async (t) => {
  const { default: worker } = await import('../app/worker.ts')
  let calls = 0
  let isPrivate = false
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls++
    if (url === 'https://api.github.com/repos/blackmath88/wishlist') {
      return Response.json({ private: isPrivate })
    }
    return githubFile({
      version: 1,
      wishes: [{ ...blank, id: 'one', title: 'Family wish', archived: false }],
    })
  })
  const env = {
    ...settings,
    ...familyEnv,
    ASSETS: { fetch: async () => new Response('asset') },
  }
  const visit = (path, cookie = '') =>
    worker.fetch(new Request(origin + path, { headers: { cookie } }), env)
  assert.equal((await visit('/owner')).status, 403)
  const locked = await visit('/?kategorie=Digitales')
  assert.match(await locked.text(), /Familiencode/)
  assert.equal((await visit('/wishlist.css')).status, 200)
  const login = await worker.fetch(attempt('0123'), env)
  assert.equal(login.status, 303)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  assert.equal((await visit('/owner', cookie)).status, 403)
  const denied = await worker.fetch(
    new Request(origin + '/owner/new', { method: 'POST', headers: { origin, cookie } }),
    env,
  )
  assert.equal(denied.status, 403)
  assert.equal(calls, 0)
  assert.equal((await visit('/', cookie)).status, 503)
  assert.equal(calls, 1)
  isPrivate = true
  const response = await visit('/', cookie)
  assert.equal(response.status, 200)
  const html = await response.text()
  assert.match(html, /Family wish/)
  assert.doesNotMatch(html, /synthetic-secret|Authorization|GITHUB_TOKEN/)
  assert.equal(calls, 3)
})

const familyEnv = {
  FAMILY_PIN: '0123',
  SESSION_SECRET: 'synthetic-secret'.repeat(3),
  PIN_LIMIT: { limit: async () => ({ success: true }) },
}
const attempt = (pin, source = origin) =>
  new Request(origin + '/unlock', {
    method: 'POST',
    body: new URLSearchParams({ pin }),
    headers: { origin: source },
  })
test('family login fails closed and throttles guesses', async () => {
  const { family } = await import('../app/family.ts')
  for (const invalid of [{ FAMILY_PIN: '123' }, { SESSION_SECRET: '' }, { PIN_LIMIT: undefined }]) {
    assert.equal((await family(attempt('0123'), { ...familyEnv, ...invalid })).status, 503)
  }
  assert.equal((await family(attempt('0123', 'https://other.test'), familyEnv)).status, 403)
  assert.equal((await family(attempt('1234'), familyEnv)).status, 403)
  assert.equal(
    (
      await family(attempt('0123'), {
        ...familyEnv,
        PIN_LIMIT: { limit: async () => ({ success: false }) },
      })
    ).status,
    429,
  )
})
test('family cookie signature, scope, rotation and expiry', async () => {
  const { family } = await import('../app/family.ts')
  const now = Date.now()
  const ok = await family(attempt('0123'), familyEnv, now)
  const set = ok.headers.get('set-cookie')
  assert.match(set, /Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000/)
  const cookie = set.split(';')[0]
  const visit = (env = familyEnv, time = now, value = cookie) =>
    family(new Request(origin, { headers: { cookie: value } }), env, time)
  assert.equal(await visit(), null)
  for (const result of [
    await visit({ ...familyEnv, FAMILY_PIN: '9999' }),
    await visit(familyEnv, now + 2592000000),
    await visit(
      familyEnv,
      now,
      cookie.replace(/\d{10}/, (v) => String(Number(v) - 1)),
    ),
  ]) {
    assert.match(await result.text(), /Familiencode/)
  }
})
