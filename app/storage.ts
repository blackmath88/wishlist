import { Effect } from 'effect'

import { type Wish, type Draft } from './domain.ts'
export interface Db {
  prepare(
    sql: string,
  ): { bind(...args: (string | number)[]): Statement } & Statement
}
interface Statement {
  first<T>(): Promise<T | null>
  all<T>(): Promise<{ results: T[] }>
  run(): Promise<unknown>
}
export function storage(db: Db) {
  const query = <A>(f: () => Promise<A>) =>
    Effect.tryPromise({
      try: f,
      catch: () =>
        new Error('Die Liste konnte nicht gespeichert oder geladen werden.'),
    })
  return {
    list: (archived = false) =>
      query(async () => {
        const r = await db
          .prepare(
            'SELECT id,data,archived FROM wishes WHERE archived=? ORDER BY seq',
          )
          .bind(Number(archived))
          .all<{ id: string; data: string; archived: number }>()
        return r.results
          .map(
            row =>
              ({
                ...JSON.parse(row.data),
                id: row.id,
                archived: !!row.archived,
              }) as Wish,
          )
          .sort((a, b) => Number(b.favorite) - Number(a.favorite))
      }),
    get: (id: string) =>
      query(async () => {
        const r = await db
          .prepare('SELECT data,archived FROM wishes WHERE id=?')
          .bind(id)
          .first<{ data: string; archived: number }>()
        return r
          ? ({ ...JSON.parse(r.data), id, archived: !!r.archived } as Wish)
          : null
      }),
    add: (id: string, draft: Draft) =>
      query(() =>
        db
          .prepare('INSERT INTO wishes(id,data) VALUES (?,?)')
          .bind(id, JSON.stringify(draft))
          .run(),
      ),
    edit: (id: string, draft: Draft) =>
      query(() =>
        db
          .prepare('UPDATE wishes SET data=? WHERE id=?')
          .bind(JSON.stringify(draft), id)
          .run(),
      ),
    archive: (id: string, value: boolean) =>
      query(() =>
        db
          .prepare('UPDATE wishes SET archived=? WHERE id=?')
          .bind(Number(value), id)
          .run(),
      ),
    remove: (id: string) =>
      query(() => db.prepare('DELETE FROM wishes WHERE id=?').bind(id).run()),
    setHash: (hash: string) =>
      query(() =>
        db
          .prepare(
            'INSERT INTO sharing(id,hash) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET hash=excluded.hash',
          )
          .bind(hash)
          .run(),
      ),
    hash: () =>
      query(
        async () =>
          (
            await db
              .prepare('SELECT hash FROM sharing WHERE id=1')
              .first<{ hash: string }>()
          )?.hash || '',
      ),
  }
}
