import { Effect } from 'effect'

import { type AccessSettings, owner } from './access.ts'
import { assets, handle } from './handler.ts'
import type { Db } from './storage.ts'
interface Bindings extends AccessSettings {
  DB: Db
  ASSETS: { fetch: (request: Request) => Promise<Response> }
}
export default {
  async fetch(request: Request, env: Bindings) {
    if (request.method === 'GET' && assets.has(new URL(request.url).pathname))
      return env.ASSETS.fetch(request)
    return Effect.runPromise(handle(request, env.DB, () => owner(request, env)))
  },
}
