import { Effect } from 'effect'

import { type Draft, blank, categories, validate } from './domain.ts'
import { StorageError, type Store } from './storage.ts'
import { render, responseHeaders } from './view.ts'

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
    headers: { Location: path, 'Cache-Control': 'no-store' },
  })
const deny = (status: number, message = 'Zugriff nicht möglich.') =>
  new Response(message, {
    status,
    headers: {
      ...responseHeaders,
      'Content-Type': 'text/plain; charset=utf-8',
      ...(status === 503 ? { 'Retry-After': '60' } : {}),
    },
  })
async function formData(request: Request) {
  const contentType = request.headers.get('content-type') ?? ''
  if (
    !contentType.startsWith('application/x-www-form-urlencoded') &&
    !contentType.startsWith('multipart/form-data;')
  )
    throw new StorageError(415)
  const reader = request.body?.getReader()
  if (!reader) throw new StorageError(400)
  const bytes = new Uint8Array(16384)
  let size = 0
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) break
    if (size + chunk.value.length > bytes.length) {
      await reader.cancel()
      throw new StorageError(413)
    }
    bytes.set(chunk.value, size)
    size += chunk.value.length
  }
  const form = await new Response(bytes.slice(0, size), {
    headers: { 'content-type': contentType },
  }).formData()
  if (
    [...form.values()].some(value => typeof value !== 'string') ||
    form.has('photo')
  )
    throw new StorageError(415)
  return form
}
export function handle(
  request: Request,
  store: Store,
  authorized: () => Promise<boolean>,
) {
  return Effect.tryPromise({
    try: async () => {
      const url = new URL(request.url),
        path = url.pathname,
        method = request.method
      const category = url.searchParams.get('kategorie') || ''
      if (category && !categories.some(c => c === category)) return deny(400)
      if (path === '/') {
        if (method !== 'GET') return deny(405)
        const { data } = await store.read()
        return Effect.runPromise(
          render({
            mode: 'public',
            wishes: data.wishes
              .filter(w => !w.archived)
              .sort((a, b) => Number(b.favorite) - Number(a.favorite)),
            category,
            base: '/',
            shareUrl: url.origin + '/',
          }),
        )
      }
      if (!/^\/owner(?:\/|$)/.test(path))
        return Effect.runPromise(render({ mode: 'error' }, 404))
      if (!(await authorized())) return deny(403)
      if (!['GET', 'POST'].includes(method)) return deny(405)
      if (method === 'POST' && request.headers.get('origin') !== url.origin)
        return deny(403)
      const route =
        /^\/owner\/(edit|archive|restore|delete)\/([a-z0-9-]{1,64})$/.exec(path)
      const id = route?.[2],
        op = route?.[1]
      const editor = path === '/owner/new' || op === 'edit'
      if (path !== '/owner' && !route && !editor) return deny(404)
      const snapshot = await store.read(),
        { data, revision } = snapshot
      const existing = data.wishes.find(w => w.id === id)
      if (id && !existing) return deny(404)
      if (path === '/owner' && method === 'GET') {
        const archive = url.searchParams.get('archiv') === '1'
        return Effect.runPromise(
          render({
            mode: 'owner',
            wishes: data.wishes
              .filter(w => w.archived === archive)
              .sort((a, b) => Number(b.favorite) - Number(a.favorite)),
            category,
            archive,
            revision,
            ...(url.searchParams.has('gespeichert')
              ? { notice: 'Gespeichert.' }
              : {}),
          }),
        )
      }
      if (editor && method === 'GET')
        return Effect.runPromise(
          render({
            mode: 'editor',
            draft: existing ?? blank,
            revision,
            ...(id ? { id } : {}),
          }),
        )
      if (method !== 'POST') return deny(404)
      const form = await formData(request)
      const expected = String(form.get('revision') ?? '')
      const conflict = expected !== revision
      if (editor) {
        const raw = Object.fromEntries(
          Object.keys(blank).map(k => [
            k,
            k === 'favorite' ? form.has(k) : String(form.get(k) ?? ''),
          ]),
        )
        let draft: Draft
        try {
          draft = validate(raw)
        } catch {
          return Effect.runPromise(
            render(
              {
                mode: 'editor',
                draft: { ...blank, ...raw },
                revision: expected,
                ...(id ? { id } : {}),
                notice:
                  'Bitte Titel, Preis und öffentlichen Anbieterlink prüfen.',
              },
              422,
            ),
          )
        }
        try {
          if (conflict) throw new StorageError(409)
          const wishes = id
            ? data.wishes.map(w =>
                w.id === id ? { ...draft, id, archived: w.archived } : w,
              )
            : [
                ...data.wishes,
                { ...draft, id: crypto.randomUUID(), archived: false },
              ]
          await store.write({ version: 1, wishes }, expected)
        } catch (error) {
          const failure =
            error instanceof StorageError ? error : new StorageError()
          return Effect.runPromise(
            render(
              {
                mode: 'editor',
                draft,
                revision: expected,
                ...(id ? { id } : {}),
                notice: failure.message,
              },
              failure.status,
            ),
          )
        }
        return redirect('/owner?gespeichert=1')
      }
      if (conflict) throw new StorageError(409)
      if (
        id &&
        existing &&
        (op === 'archive' ||
          op === 'restore' ||
          (op === 'delete' && existing.archived))
      ) {
        const wishes =
          op === 'delete'
            ? data.wishes.filter(w => w.id !== id)
            : data.wishes.map(w =>
                w.id === id ? { ...w, archived: op === 'archive' } : w,
              )
        await store.write({ version: 1, wishes }, expected)
        return redirect(
          '/owner?gespeichert=1' + (op === 'delete' ? '&archiv=1' : ''),
        )
      }
      return deny(404)
    },
    catch: error => error,
  }).pipe(
    Effect.catch(error =>
      Effect.succeed(
        deny(
          error instanceof StorageError ? error.status : 503,
          error instanceof StorageError
            ? error.message
            : new StorageError().message,
        ),
      ),
    ),
  )
}
