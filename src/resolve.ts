import { Composer, relativePath } from './composer.ts'
import { languageFor } from './languages.ts'
import { resolveSymbol } from './navigation/resolve.ts'
import {
  keyFor,
  normalizeLines,
  type Analyze,
  type Destination,
  type GlobalKind,
  type Link,
  type ListFiles,
  type ReadFile,
  type Source,
  type Target,
} from './symbols.ts'

type Context = {
  current: Source
  original: Source
  read: ReadFile
  list?: ListFiles
  analyze: Analyze
  signal?: AbortSignal
  position?: number
  missingDependency?: (path: string) => void
}

const MAX_READS = 72
const MAX_STEPS = 120
const MAX_CHARS = 4_000_000

export class LookupLimit extends Error {}

function unique(results: Destination[]): Destination[] {
  return [...new Map(results.map((d) => [d.file.path + ':' + d.definition.from, d])).values()]
}

/**
 * Each jump has a bounded, short-lived cache. The open buffer always wins
 * over disk, including when a link leads back into an unsaved document.
 */
export async function resolveDefinition(target: Link['target'], context: Context): Promise<Destination[]> {
  const { current, original, analyze, signal } = context
  const files = new Map<string, Source>([
    [current.path, current],
    [original.path, original],
  ])
  const contents = new Map<string, string | null>()
  let chars = 0
  let steps = 0
  const check = () => {
    signal?.throwIfAborted()
    if (++steps > MAX_STEPS) throw new LookupLimit()
  }

  const read: ReadFile = async (path) => {
    signal?.throwIfAborted()
    if (!path || relativePath(path) !== path) return null
    if (contents.has(path)) return contents.get(path) ?? null
    if (contents.size >= MAX_READS) throw new LookupLimit()
    const content = await context.read(path, signal)
    signal?.throwIfAborted()
    chars += content?.length ?? 0
    if (chars > MAX_CHARS) throw new LookupLimit()
    contents.set(path, content)
    return content
  }
  async function load(path: string) {
    signal?.throwIfAborted()
    if (!path || !languageFor(path) || relativePath(path) !== path) return
    const known = files.get(path)
    if (known) return known
    const raw = await read(path)
    if (!raw) return
    const content = normalizeLines(raw)
    const file = { path, content, index: await analyze(content, path) }
    signal?.throwIfAborted()
    files.set(path, file)
    return file
  }
  const list: ListFiles | undefined =
    context.list &&
    (async (path) => {
      check()
      if (path !== '.' && relativePath(path) !== path) return []
      const entries = await context.list!(path, signal)
      signal?.throwIfAborted()
      return entries
    })

  if (target.kind === 'symbol')
    return unique(
      await resolveSymbol(target, current, { load, read, list, check, position: context.position }),
    )
  const composer = new Composer(read, current.path, original.path)

  async function find(
    kind: GlobalKind,
    name: string,
    searchSiblings = false,
  ): Promise<Destination | undefined> {
    const matches = (file: Source) => {
      const definition = file.index.definitions.find(
        (d) => d.kind === kind && keyFor(kind, d.name) === keyFor(kind, name),
      )
      if (definition) return { file, definition }
    }
    for (const known of files.values()) {
      const found = matches(known)
      if (found) return found
    }
    const absent: string[] = []
    for await (const path of composer.candidates(kind, name, searchSiblings ? list : undefined)) {
      if (files.has(path)) continue
      const file = await load(path)
      if (!file) {
        if (contents.get(path) === null) absent.push(path)
        continue
      }
      const found = matches(file)
      if (found) return found
    }
    if (kind === 'class' && context.missingDependency) {
      const missing = composer.missingDependency(absent)
      if (missing) context.missingDependency(missing)
    }
  }

  async function findMember(
    owner: string,
    ref: Extract<Target, { receivers: Target[] }>,
    visited: Set<string>,
  ): Promise<Destination[]> {
    check()
    const key = owner.toLowerCase()
    if (visited.has(key)) return []
    visited.add(key)
    const type = await find('class', owner)
    if (!type) return []
    const { file, definition } = type
    const direct = file.index.definitions.find(
      (d) =>
        d.owner?.toLowerCase() === key &&
        d.kind === ref.kind &&
        keyFor(d.kind, d.name) === keyFor(d.kind, ref.name),
    )
    if (direct) return [{ file, definition: direct }]
    // PHP priority is the class itself, traits, then inherited members.
    for (const bases of [definition.traits, definition.parents]) {
      const results: Destination[] = []
      for (const base of bases ?? []) results.push(...(await findMember(base, ref, visited)))
      if (results.length) return results
    }
    return []
  }

  async function resolve(ref: Target): Promise<Destination[]> {
    check()
    if (!('receivers' in ref)) {
      const found =
        (await find(ref.kind, ref.name, !ref.fallback)) ??
        (ref.fallback ? await find(ref.kind, ref.fallback) : undefined)
      return found ? [found] : []
    }
    const names = new Set<string>()
    for (const receiver of ref.receivers) {
      if (receiver.kind === 'class') names.add(receiver.name)
      else
        for (const { definition } of await resolve(receiver)) {
          for (const type of definition.types ?? []) names.add(type)
        }
    }
    const results: Destination[] = []
    const visited = new Set<string>()
    for (const name of names) results.push(...(await findMember(name, ref, visited)))
    return unique(results)
  }

  return resolve(target)
}
