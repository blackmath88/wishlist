import { Clock, Effect, Schema } from 'effect'

import { contents, validate } from './domain.ts'

export const MAX_JSON_BYTES = 256 * 1024
const wishSchema = Schema.Struct({
  ...contents.fields,
  id: Schema.String,
  archived: Schema.Boolean,
})
const documentSchema = Schema.Struct({
  version: Schema.Literal(1),
  wishes: Schema.Array(wishSchema),
})
export type Wishlist = typeof documentSchema.Type
export interface Snapshot {
  data: Wishlist
  revision: string
}
export interface Store {
  read(): Promise<Snapshot>
  write(data: Wishlist, revision: string): Promise<void>
}
export class StorageError extends Error {
  readonly status: number
  constructor(status = 503) {
    super(
      status === 409
        ? 'Die Liste wurde inzwischen geändert. Bitte neu laden und die Änderung erneut eingeben.'
        : 'Die Liste ist gerade nicht verfügbar. Bitte später neu laden; vor erneutem Speichern den Stand prüfen.',
    )
    this.status = status
  }
}
export function decodeDocument(text: string): Wishlist {
  if (new TextEncoder().encode(text).length > MAX_JSON_BYTES)
    throw new StorageError(413)
  const data = Schema.decodeUnknownSync(documentSchema)(JSON.parse(text), {
    onExcessProperty: 'error',
  })
  if (data.wishes.length > 200) throw new StorageError(413)
  const ids = new Set<string>()
  const wishes = data.wishes.map(wish => {
    if (!/^[a-z0-9-]{1,64}$/.test(wish.id) || ids.has(wish.id))
      throw new StorageError()
    ids.add(wish.id)
    const { id, archived, ...draft } = wish
    return { ...validate(draft), id, archived }
  })
  return { version: 1, wishes }
}
export function encodeDocument(data: Wishlist): string {
  const text = JSON.stringify(data, null, 2) + '\n'
  decodeDocument(text)
  return text
}
export interface GitHubSettings {
  GITHUB_TOKEN?: string
  DATA_REPOSITORY?: string
  DATA_BRANCH?: string
}
const fileSchema = Schema.Struct({
  sha: Schema.String,
  content: Schema.String,
  encoding: Schema.Literal('base64'),
})
// No application/CDN data cache: each read sees the latest committed file.
// Back off after upstream failures; never retry a write automatically.
export function githubStore(
  env: GitHubSettings,
  send: typeof fetch = fetch,
): Store {
  if (
    env.DATA_REPOSITORY !== 'blackmath88/wishlist' ||
    !env.DATA_BRANCH ||
    !/^[a-zA-Z0-9/_-]+$/.test(env.DATA_BRANCH) ||
    !env.GITHUB_TOKEN
  )
    throw new StorageError()
  const endpoint = `https://api.github.com/repos/${env.DATA_REPOSITORY}/contents/data/wishlist.json`
  const headers = {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2026-03-10',
    'User-Agent': 'wishlist',
    'Content-Type': 'application/json',
  }
  let retryAfter = 0
  async function call(url: string, init: RequestInit = {}) {
    if ((await Effect.runPromise(Clock.currentTimeMillis)) < retryAfter)
      throw new StorageError()
    let response: Response
    try {
      response = await send(url, {
        ...init,
        headers,
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      })
    } catch {
      throw new StorageError()
    }
    if (!response.ok) {
      if (response.status === 409 || response.status === 422)
        throw new StorageError(409)
      if (response.status === 429 || response.status === 403) {
        const seconds = Number(response.headers.get('retry-after'))
        const reset =
          Number(response.headers.get('x-ratelimit-reset')) * 1000 -
          (await Effect.runPromise(Clock.currentTimeMillis))
        retryAfter =
          (await Effect.runPromise(Clock.currentTimeMillis)) +
          Math.min(3600000, Math.max(60000, (seconds || 0) * 1000, reset || 0))
      } else if (response.status >= 500)
        retryAfter = (await Effect.runPromise(Clock.currentTimeMillis)) + 5000
      throw new StorageError()
    }
    return response
  }
  return {
    async read() {
      const response = await call(
        endpoint + '?ref=' + encodeURIComponent(env.DATA_BRANCH!),
      )
      // GitHub returns base64 plus metadata; bound the envelope too.
      const reader = response.body?.getReader()
      if (!reader) throw new StorageError()
      let size = 0
      const chunks: Uint8Array[] = []
      while (true) {
        const part = await reader.read()
        if (part.done) break
        size += part.value.length
        if (size > MAX_JSON_BYTES * 2) {
          await reader.cancel()
          throw new StorageError(413)
        }
        chunks.push(part.value)
      }
      const bytes = new Uint8Array(size)
      let offset = 0
      for (const part of chunks) {
        bytes.set(part, offset)
        offset += part.length
      }
      const file = Schema.decodeUnknownSync(fileSchema)(
        JSON.parse(new TextDecoder().decode(bytes)),
      )
      if (!/^[a-f0-9]{40,64}$/.test(file.sha)) throw new StorageError()
      const text = new TextDecoder('utf-8', { fatal: true }).decode(
        Uint8Array.from(atob(file.content.replace(/\s/g, '')), c =>
          c.charCodeAt(0),
        ),
      )
      return { data: decodeDocument(text), revision: file.sha }
    },
    async write(data, revision) {
      if (!/^[a-f0-9]{40,64}$/.test(revision)) throw new StorageError(409)
      const bytes = new TextEncoder().encode(encodeDocument(data))
      let binary = ''
      for (const byte of bytes) binary += String.fromCharCode(byte)
      await call(endpoint, {
        method: 'PUT',
        body: JSON.stringify({
          message: 'data: update wishlist',
          content: btoa(binary),
          sha: revision,
          branch: env.DATA_BRANCH,
        }),
      })
    },
  }
}
