import { Clock, Effect } from 'effect'
interface Key extends JsonWebKey {
  kid: string
}
export interface AccessSettings {
  ACCESS_TEAM?: string
  ACCESS_AUD?: string
  OWNER_EMAIL?: string
}
const cache = new Map<string, { until: number; keys: Key[] }>()
const bytes = (data: string) =>
  Uint8Array.from(atob(data.replaceAll('-', '+').replaceAll('_', '/')), c =>
    c.charCodeAt(0),
  )
export async function owner(req: Request, env: AccessSettings) {
  const team = env.ACCESS_TEAM
  if (
    !team ||
    !/^[a-z0-9-]{1,63}$/.test(team) ||
    !env.ACCESS_AUD ||
    !env.OWNER_EMAIL
  )
    return false
  const issuer = 'https://' + team + '.cloudflareaccess.com'
  const token = req.headers.get('Cf-Access-Jwt-Assertion') || ''
  try {
    const parts = token.split('.')
    if (parts.length !== 3 || token.length > 16384) return false
    const [header, payload, sig] = parts
    if (!header || !payload || !sig) return false
    const h = JSON.parse(new TextDecoder().decode(bytes(header))),
      p = JSON.parse(new TextDecoder().decode(bytes(payload)))
    const now = (await Effect.runPromise(Clock.currentTimeMillis)) / 1000
    if (
      h.alg !== 'RS256' ||
      typeof h.kid !== 'string' ||
      p.iss !== issuer ||
      !Array.isArray(p.aud) ||
      !p.aud.includes(env.ACCESS_AUD) ||
      !Number.isFinite(p.exp) ||
      p.exp <= now ||
      (p.nbf !== undefined && (!Number.isFinite(p.nbf) || p.nbf > now)) ||
      typeof p.email !== 'string' ||
      p.email.toLowerCase() !== env.OWNER_EMAIL.toLowerCase()
    )
      return false
    let keys = cache.get(issuer)
    if (!keys || keys.until < now) {
      const r = await fetch(issuer + '/cdn-cgi/access/certs', {
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      })
      if (!r.ok) return false
      const { keys: values }: { keys: Key[] } = await r.json()
      keys = { keys: values, until: now + 300 }
      cache.set(issuer, keys)
    }
    const key = keys.keys.find(k => k.kid === h.kid && k.kty === 'RSA')
    if (!key) return false
    const verifyKey = await crypto.subtle.importKey(
      'jwk',
      key,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    )
    return crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      verifyKey,
      bytes(sig),
      new TextEncoder().encode(header + '.' + payload),
    )
  } catch {
    return false
  }
}
