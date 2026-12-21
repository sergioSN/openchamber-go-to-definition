import { realpath, stat } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isAbsolute, relative, resolve, sep, parse } from 'node:path'
import { relativePath } from '../composer.ts'
import { languageFor } from '../languages.ts'
import { commands, isPoint, offsetAt, type Location, type Request } from './protocol.ts'

export function projectPath(root: string, path: string) {
  const local = relative(root, path)
  if (!local || isAbsolute(local)) return
  const clean = local.split(sep).join('/')
  if (relativePath(clean) === clean && languageFor(clean)) return clean
}

// Check both the lexical and canonical path for each document. Keep both
// buffers under the same canonical project root.
async function snapshot(root: string, input: Pick<Request, 'path' | 'content'>) {
  if (
    !input ||
    typeof input.path !== 'string' ||
    !input.path ||
    relativePath(input.path) !== input.path ||
    typeof input.content !== 'string' ||
    input.content.length > 2_000_000
  )
    return
  const language = languageFor(input.path)
  if (!language) return
  const source = await realpath(resolve(root, input.path)).catch(() => undefined)
  if (!source || !projectPath(root, source) || !(await stat(source)).isFile()) return
  return { uri: pathToFileURL(source).href, language, text: input.content }
}

export async function documentFor(value: unknown) {
  if (!value || typeof value !== 'object') return
  const input = value as Request
  if (typeof input.root !== 'string' || !isAbsolute(input.root) || !isPoint(input.position)) return
  const root = await realpath(input.root).catch(() => undefined)
  if (!root || root === parse(root).root) return
  const current = await snapshot(root, input)
  if (!current || offsetAt(current.text, input.position) === undefined) return
  const original = input.original === undefined ? undefined : await snapshot(root, input.original)
  if (
    input.original !== undefined &&
    (!original ||
      original.uri === current.uri ||
      commands[original.language][0] !== commands[current.language][0])
  )
    return
  return { ...current, root, position: input.position, original }
}

export type Document = NonNullable<Awaited<ReturnType<typeof documentFor>>>

export async function locationsFor(raw: unknown, root: string) {
  const items = Array.isArray(raw) ? raw : [raw]
  const locations: Location[] = []
  const seen = new Set<string>()
  for (const item of items.slice(0, 32)) {
    const uri = item?.targetUri ?? item?.uri
    const range = item?.targetSelectionRange ?? item?.range ?? item?.targetRange
    if (
      typeof uri !== 'string' ||
      !uri.startsWith('file:///') ||
      !isPoint(range?.start) ||
      !isPoint(range?.end)
    )
      continue
    try {
      const path = fileURLToPath(uri)
      if (!projectPath(root, path)) continue
      const local = projectPath(root, await realpath(path))
      if (!local) continue
      const key = local + ':' + range.start.line + ':' + range.start.character
      if (seen.has(key)) continue
      seen.add(key)
      locations.push({ path: local, start: range.start, end: range.end })
      if (locations.length === 12) break
    } catch {
      // The server can return a stale URI while a project is being edited.
    }
  }
  return locations
}
