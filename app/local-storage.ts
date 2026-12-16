import { createHash, randomUUID } from 'node:crypto'
import { open, readFile, rename, stat, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  MAX_JSON_BYTES,
  StorageError,
  type Store,
  decodeDocument,
  encodeDocument,
} from './storage.ts'

export function fileStore(file: string | URL): Store {
  const path = file instanceof URL ? fileURLToPath(file) : file
  async function read() {
    if ((await stat(path)).size > MAX_JSON_BYTES) throw new StorageError(413)
    const text = await readFile(path, 'utf8')
    return {
      data: decodeDocument(text),
      revision: createHash('sha256').update(text).digest('hex'),
    }
  }
  return {
    read,
    async write(data, revision) {
      const text = encodeDocument(data)
      const lock = await open(path + '.lock', 'wx').catch(() => {
        throw new StorageError(409)
      })
      const temporary = path + '.' + randomUUID() + '.tmp'
      try {
        if ((await read()).revision !== revision) throw new StorageError(409)
        const output = await open(temporary, 'wx', 0o600)
        try {
          await output.writeFile(text)
          await output.sync()
        } finally {
          await output.close()
        }
        await rename(temporary, path)
        const directory = await open(dirname(path), 'r')
        try {
          await directory.sync()
        } finally {
          await directory.close()
        }
      } finally {
        await unlink(temporary).catch(() => {})
        await lock.close()
        await unlink(path + '.lock')
      }
    },
  }
}
