import { Effect } from 'effect'

import { type Draft, blank, categories, validate } from './domain.ts'
import { type Db, storage } from './storage.ts'
import { render, responseHeaders } from './view.ts'

const hex = (buffer: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(buffer), n => n.toString(16).padStart(2, '0')).join(
    '',
  )
const digest = async (text: string) =>
  hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
export const assets = new Set([
  '/wishlist.css',
  '/share.js',
  '/art/tasse.svg',
  '/art/bewegung.svg',
  '/art/wolke.svg',
])
const redirect = (path: string) =>
  new Response(null, {
    status: 303,
    headers: {
      Location: path,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  })
const deny = (status: number) =>
  new Response('Zugriff nicht möglich.', {
    status,
    headers: {
      ...responseHeaders,
      'Content-Type': 'text/plain; charset=utf-8',
    },
  })
export function handle(
  request: Request,
  db: Db,
  authorized: () => Promise<boolean>,
) {
  return Effect.gen(function* () {
    const url = new URL(request.url),
      path = url.pathname,
      store = storage(db),
      method = request.method
    const category = url.searchParams.get('kategorie') || ''
    if (category && !categories.some(c => c === category)) return deny(400)
    const share = /^\/s\/([0-9a-f]{64})$/.exec(path)
    if (share) {
      if (method !== 'GET') return deny(405)
      if (
        (yield* store.hash()) !==
        (yield* Effect.promise(() => digest(share[1]!)))
      )
        return yield* render({ mode: 'error' }, 404)
      return yield* render({
        mode: 'family',
        wishes: yield* store.list(),
        category,
        base: path,
      })
    }
    if (path === '/') return redirect('/owner')
    if (!/^\/owner(?:\/|$)/.test(path))
      return yield* render({ mode: 'error' }, 404)
    if (!(yield* Effect.promise(authorized))) return deny(403)
    if (method === 'POST' && request.headers.get('origin') !== url.origin)
      return deny(403)
    if (path === '/owner' && method === 'GET') {
      const archive = url.searchParams.get('archiv') === '1'
      return yield* render({
        mode: 'owner',
        wishes: yield* store.list(archive),
        category,
        archive,
        ...(url.searchParams.has('gespeichert')
          ? { notice: 'Gespeichert.' }
          : {}),
      })
    }
    if (path === '/owner/share' && method === 'GET')
      return yield* render({ mode: 'share', hasShare: !!(yield* store.hash()) })
    if (path === '/owner/share/rotate' && method === 'POST') {
      const token = hex(crypto.getRandomValues(new Uint8Array(32)))
      yield* store.setHash(yield* Effect.promise(() => digest(token)))
      return yield* render({
        mode: 'share',
        hasShare: true,
        shareUrl: url.origin + '/s/' + token,
      })
    }
    if (path === '/owner/share/revoke' && method === 'POST') {
      yield* store.setHash('')
      return redirect('/owner/share')
    }
    const route =
      /^\/owner\/(edit|archive|restore|delete)\/([a-z0-9-]{1,64})$/.exec(path)
    const id = route?.[2],
      op = route?.[1]
    const existing = id ? yield* store.get(id) : null
    if (id && !existing) return deny(404)
    const editor = path === '/owner/new' || op === 'edit'
    if (editor && method === 'GET')
      return yield* render({
        mode: 'editor',
        draft: existing ?? blank,
        ...(id ? { id } : {}),
      })
    if (editor && method === 'POST') {
      const contentType = request.headers.get('content-type') ?? ''
      if (
        !contentType.startsWith('application/x-www-form-urlencoded') &&
        !contentType.startsWith('multipart/form-data;')
      )
        return deny(415)
      if (Number(request.headers.get('content-length')) > 118000)
        return deny(413)
      const reader = request.body?.getReader()
      if (!reader) return deny(400)
      const bytes = new Uint8Array(118000)
      let size = 0
      while (true) {
        const chunk = yield* Effect.promise(() => reader.read())
        if (chunk.done) break
        if (size + chunk.value.length > bytes.length) {
          yield* Effect.promise(() => reader.cancel())
          return deny(413)
        }
        bytes.set(chunk.value, size)
        size += chunk.value.length
      }
      const form = yield* Effect.promise(() =>
        new Response(bytes.slice(0, size), {
          headers: { 'content-type': contentType },
        }).formData(),
      )
      const raw = Object.fromEntries(
        Object.keys(blank).map(k => [
          k,
          k === 'favorite' ? form.has(k) : String(form.get(k) ?? ''),
        ]),
      )
      let draft: Draft
      try {
        const photo = form.get('photo')
        if (photo && typeof photo !== 'string' && photo.size) {
          if (photo.size > 96 * 1024)
            throw Error('Bitte ein Bild unter 96 KB wählen.')
          const b = new Uint8Array(
            yield* Effect.promise(() => photo.arrayBuffer()),
          )
          const png = [137, 80, 78, 71, 13, 10, 26, 10].every(
            (v, i) => b[i] === v,
          )
          const jpeg = b[0] === 255 && b[1] === 216 && b[2] === 255
          if (!png && !jpeg)
            throw Error('Bitte ein JPEG- oder PNG-Bild wählen.')
          let binary = ''
          for (const value of b) binary += String.fromCharCode(value)
          raw.photo =
            'data:image/' + (png ? 'png' : 'jpeg') + ';base64,' + btoa(binary)
        } else if (existing?.photo && !form.has('removePhoto'))
          raw.photo = existing.photo
        draft = validate(raw)
      } catch (e) {
        const notice =
          e instanceof Error && !e.message.includes('Expected')
            ? e.message.slice(0, 180)
            : 'Bitte die Eingaben prüfen.'
        return yield* render(
          {
            mode: 'editor',
            draft: { ...blank, ...raw },
            ...(id ? { id } : {}),
            notice,
          },
          422,
        )
      }
      const save = id
        ? store.edit(id, draft)
        : store.add(crypto.randomUUID(), draft)
      const saved = yield* Effect.result(save)
      if (saved._tag === 'Failure')
        return yield* render(
          {
            mode: 'editor',
            draft,
            ...(id ? { id } : {}),
            notice: 'Speichern fehlgeschlagen. Bitte erneut versuchen.',
          },
          503,
        )
      return redirect('/owner?gespeichert=1')
    }
    if (id && existing && method === 'POST') {
      if (op === 'archive' || op === 'restore') {
        yield* store.archive(id, op === 'archive')
        return redirect('/owner')
      }
      if (op === 'delete' && existing.archived) {
        yield* store.remove(id)
        return redirect('/owner?archiv=1')
      }
    }
    return deny(404)
  }).pipe(Effect.catchCause(() => Effect.succeed(deny(503))))
}
