import { responseHeaders } from './view.ts'

export interface FamilySettings {
  FAMILY_PIN?: string
  SESSION_SECRET?: string
  PIN_LIMIT?: { limit(input: { key: string }): Promise<{ success: boolean }> }
}
const lifetime = 30 * 86400
const name = '__Host-wishlist'
const encode = (value: string) => new TextEncoder().encode(value)
const headers = { ...responseHeaders, 'Referrer-Policy': 'same-origin' }

function screen(status = 200, error = '') {
  return new Response(
    `<!doctype html><html lang="de"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Wunschliste · Familiencode</title><link rel="stylesheet" href="/wishlist.css"></head>
<body><main class="family"><h1>Wunschliste</h1>
<form method="post" action="/unlock">
<label for="pin">Vierstelliger Familiencode</label>
<input id="pin" name="pin" type="password" inputmode="numeric" autocomplete="off"
pattern="[0-9]{4}" maxlength="4" required aria-describedby="hint">
<p id="hint">${error || 'Dieses Gerät bleibt 30 Tage angemeldet.'}</p>
<button class="primary">Liste öffnen</button></form></main></body></html>`,
    {
      status,
      headers: status === 429 ? { ...headers, 'Retry-After': '60' } : headers,
    },
  )
}

async function matches(request: Request, pin: string) {
  const reader = request.body?.getReader()
  if (!reader) {
    return false
  }
  const expected = encode('pin=' + pin)
  let offset = 0
  while (true) {
    const part = await reader.read()
    if (part.done) {
      return offset === expected.length
    }
    if (
      part.value.length + offset > expected.length ||
      !part.value.every((byte, index) => byte === expected[offset + index])
    ) {
      await reader.cancel()
      return false
    }
    offset += part.value.length
  }
}

export async function family(request: Request, env: FamilySettings, now = Date.now()) {
  const url = new URL(request.url)
  const unlock = url.pathname === '/unlock'
  if (request.method !== (unlock ? 'POST' : 'GET')) {
    return new Response(null, { status: 405, headers })
  }
  const pin = env.FAMILY_PIN
  const secret = env.SESSION_SECRET
  if (!pin || !/^[0-9]{4}$/.test(pin) || !secret || secret.length < 32 || !env.PIN_LIMIT) {
    return new Response('Die Wunschliste ist noch nicht eingerichtet.', { status: 503, headers })
  }
  const key = await crypto.subtle.importKey(
    'raw',
    encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
  const message = (expiry: string) => encode(JSON.stringify(['family-v1', url.origin, pin, expiry]))
  const seconds = Math.floor(now / 1000)
  if (!unlock) {
    const token = request.headers
      .get('Cookie')
      ?.split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(name + '='))
      ?.slice(name.length + 1)
    const [, expiry, mac] = /^(\d{10})\.([A-Za-z0-9+/]{43}=)$/.exec(token ?? '') ?? []
    if (
      expiry &&
      mac &&
      Number(expiry) > seconds &&
      Number(expiry) <= seconds + lifetime &&
      (await crypto.subtle.verify(
        'HMAC',
        key,
        Uint8Array.from(atob(mac), (c) => c.charCodeAt(0)),
        message(expiry),
      ))
    ) {
      return null
    }
    return screen()
  }
  if (request.headers.get('Origin') !== url.origin) {
    return new Response(null, { status: 403, headers })
  }
  if (!(await env.PIN_LIMIT.limit({ key: 'family' })).success) {
    return screen(429, 'Zu viele Versuche. Bitte warte eine Minute.')
  }
  if (
    request.headers.get('Content-Type')?.split(';')[0] !== 'application/x-www-form-urlencoded' ||
    !(await matches(request, pin))
  ) {
    return screen(403, 'Der Code stimmt nicht. Versuch es noch einmal.')
  }
  const expiry = String(seconds + lifetime)
  const signature = await crypto.subtle.sign('HMAC', key, message(expiry))
  const value = expiry + '.' + btoa(String.fromCharCode(...new Uint8Array(signature)))
  return new Response(null, {
    status: 303,
    headers: {
      ...headers,
      Location: '/',
      'Set-Cookie':
        name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + lifetime,
    },
  })
}
