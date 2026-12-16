import { Effect } from 'effect'

import { type AccessSettings, owner } from './access.ts'
import { family, type FamilySettings } from './family.ts'
import { assets, handle } from './handler.ts'
import { type GitHubSettings, type Store, githubStore } from './storage.ts'
import { responseHeaders } from './view.ts'
interface Bindings extends AccessSettings, FamilySettings, GitHubSettings {
  ASSETS: { fetch: (request: Request) => Promise<Response> }
}
const stores = new WeakMap<Bindings, Store>()
export default {
  async fetch(request: Request, env: Bindings) {
    if (request.method === 'GET' && assets.has(new URL(request.url).pathname))
      return env.ASSETS.fetch(request)
    try {
      const path = new URL(request.url).pathname
      if (path === '/' || path === '/unlock') {
        const gate = await family(request, env)
        if (gate) {
          return gate
        }
      }
      let store = stores.get(env)
      if (!store) {
        store = githubStore(env, async (url, init) => {
          const metadata = await fetch('https://api.github.com/repos/blackmath88/wishlist', {
            ...init,
            method: 'GET',
            body: null,
          })
          if (!metadata.ok || (await metadata.json()).private !== true) {
            throw new Error('Private storage required')
          }
          return fetch(url, init)
        })
        stores.set(env, store)
      }
      return await Effect.runPromise(handle(request, store, () => owner(request, env)))
    } catch {
      return new Response('Die Liste ist gerade nicht verfügbar. Bitte später erneut versuchen.', {
        status: 503,
        headers: { ...responseHeaders, 'Retry-After': '60' },
      })
    }
  },
}
