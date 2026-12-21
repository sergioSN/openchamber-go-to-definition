import { HostRequestError, type HostClient } from '@openchamber/sdk'
import type { ListFiles, ReadFile } from './symbols.ts'

/** One instance per open document. Avoid HTTP 404s when trying alternatives.
 * Revalidate source files on every jump. Cache only Composer metadata briefly.
 */
export function projectReader(host: Pick<HostClient, 'readFile' | 'stat' | 'listDir'>) {
  const metadata = new Map<string, { at: number; value: string | null }>()
  const read: ReadFile = async (path, signal) => {
    signal?.throwIfAborted()
    const json = path.endsWith('.json')
    const hit = metadata.get(path)
    if (hit && Date.now() - hit.at < 10_000) return hit.value
    let value = null
    try {
      const { kind } = await host.stat(path)
      // Requests are relative to the project active at the instant of each
      // SDK call. A directory switch can invalidate the stat we just got.
      signal?.throwIfAborted()
      if (kind === 'file') value = (await host.readFile(path)).content
    } catch (e) {
      // A file can disappear between stat and read. Other errors are actionable.
      if (!(e instanceof HostRequestError && e.code === 'NOT_FOUND')) throw e
    }
    signal?.throwIfAborted()
    if (json && (metadata.size < 64 || hit)) metadata.set(path, { at: Date.now(), value })
    return value
  }
  const list: ListFiles = async (path, signal) => {
    signal?.throwIfAborted()
    try {
      if ((await host.stat(path)).kind !== 'directory') return []
      signal?.throwIfAborted()
      const { entries } = await host.listDir(path)
      signal?.throwIfAborted()
      return entries.filter((e) => e.kind === 'file').map((e) => e.name)
    } catch (e) {
      if (e instanceof HostRequestError && e.code === 'NOT_FOUND') return []
      throw e
    }
  }
  return { read, list }
}
