import { Effect } from 'effect'

import { type AccessSettings, owner } from './access.ts'
import { assets, handle } from './handler.ts'
import { type GitHubSettings, type Store, githubStore } from './storage.ts'
import { responseHeaders } from './view.ts'
interface Bindings extends AccessSettings, GitHubSettings {
  ASSETS: { fetch: (request: Request) => Promise<Response> }
}
const stores = new WeakMap<Bindings, Store>()
export default {
  async fetch(request: Request, env: Bindings) {
    if (request.method === 'GET' && assets.has(new URL(request.url).pathname))
      return env.ASSETS.fetch(request)
    try {
      let store = stores.get(env)
      if (!store) {
        store = githubStore(env)
        stores.set(env, store)
      }
      return await Effect.runPromise(
        handle(request, store, () => owner(request, env)),
      )
    } catch {
      return new Response(
        'Die Liste ist gerade nicht verfügbar. Bitte später erneut versuchen.',
        { status: 503, headers: { ...responseHeaders, 'Retry-After': '60' } },
      )
    }
  },
}
