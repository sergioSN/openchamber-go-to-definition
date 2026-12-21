import type { GuestServiceRequest, GuestRequestResult } from '@openchamber/sdk'
import { relativePath } from '../composer.ts'
import { languageFor } from '../languages.ts'
import { normalizeLines, type Source, type Analyze, type Destination, type ReadFile } from '../symbols.ts'
import { offsetAt, positionAt, commands, type Response, type Request } from './protocol.ts'

export type DefinitionHost = {
  serviceRequest(request: GuestServiceRequest & { responseType?: 'text' }): Promise<GuestRequestResult>
}

type Context = {
  root: string
  host: DefinitionHost
  current: Source
  original: Source
  position: number
  signal: AbortSignal
  analyze: Analyze
  read: ReadFile
  bytes: boolean
}

export async function serverDefinitions(ctx: Context) {
  const { root, host, current, original, signal, position, read, analyze } = ctx
  const language = languageFor(current.path)
  if (!language) throw new Error('Unsupported document')
  const input: Request = {
    root,
    path: current.path,
    content: current.content,
    position: positionAt(current.content, position),
  }
  // When following a call back into the editor, a disk-based result could
  // point at an entirely different line after an unsaved edit.
  const sourceLanguage = languageFor(original.path)
  if (
    current.path !== original.path &&
    sourceLanguage &&
    commands[sourceLanguage][0] === commands[language][0]
  ) {
    input.original = { path: original.path, content: original.content }
  }
  const body = JSON.stringify(input)
  if (body.length > 64000 && !ctx.bytes) throw new Error('Host cannot send a large document')
  const payload = body.length > 64000 ? { bytes: new TextEncoder().encode(body) } : { body }
  signal.throwIfAborted()
  const response = await host.serviceRequest({ method: 'POST', path: '/definition', ...payload })
  signal.throwIfAborted()
  if (response.status !== 200) throw new Error('Service unavailable')
  const result = JSON.parse(response.body) as Response
  if (result.status !== 'ok' || !Array.isArray(result.locations)) throw new Error('Server unavailable')
  const files = new Map([
    [original.path, original],
    [current.path, current],
  ])
  const matches: Destination[] = []
  let total = 0
  for (const item of result.locations.slice(0, 12)) {
    signal.throwIfAborted()
    const { path } = item
    if (!path || relativePath(path) !== path || !languageFor(path)) continue
    if (path === original.path && current.path !== path && !input.original) continue
    let file = files.get(path)
    if (!file) {
      const raw = await read(path, signal)
      if (!raw) continue
      total += raw.length
      if (total > 4_000_000) break
      const content = normalizeLines(raw)
      const index = await analyze(content, path)
      signal.throwIfAborted()
      file = { path, content, index }
      files.set(path, file)
    }
    const from = offsetAt(file.content, item.start)
    let to = offsetAt(file.content, item.end)
    if (from === undefined || to === undefined || to < from || from === file.content.length) continue
    if (path === current.path && from <= position && position <= to) continue
    // Servers may return a point, a token, or the full declaration. Keep the
    // visible highlight on the first token if there is no selection range.
    if (to === from || to - from > 256 || file.content.slice(from, to).includes('\n')) {
      const token = /^[\p{L}\d_$]+/u.exec(file.content.slice(from, from + 128))?.[0]
      to = from + (token?.length || 1)
    }
    matches.push({ file, definition: { from, to, kind: 'constant', name: file.content.slice(from, to) } })
  }
  return { matches, server: commands[language][0] }
}
