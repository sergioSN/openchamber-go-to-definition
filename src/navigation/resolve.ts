import type { Destination, ListFiles, ReadFile, Source, SymbolRef } from '../symbols.ts'
import { languageFor, isWeb } from '../languages.ts'
import { classPaths, goFolder, join, pythonPaths, rustPaths, webPaths } from './paths.ts'

type Context = {
  load: (path: string) => Promise<Source | undefined>
  read: ReadFile
  list?: ListFiles
  check: () => void
  position?: number
}

function definitions(file: Source, ref: SymbolRef, position?: number): Destination[] {
  const all = file.index.definitions.filter(
    (d) =>
      d.name === ref.name &&
      d.owner === ref.owner &&
      (!d.scope || (position !== undefined && d.scope.from <= position && d.scope.to > position)),
  )
  if (!all.length) return []
  const width = (d: (typeof all)[number]) => (d.scope ? d.scope.to - d.scope.from : Infinity)
  const best = all.reduce((min, d) => Math.min(min, width(d)), Infinity)
  return all.filter((d) => width(d) === best).map((definition) => ({ file, definition }))
}

function firstDeclaration(file: Source): Destination[] {
  const definition = file.index.definitions.find((d) => !d.owner && !d.scope)
  if (definition) return [{ file, definition }]
  // A module import can name a directory entry point that contains only
  // re-exports. Open that file without inventing a named declaration.
  const first = /\S+/.exec(file.content)
  if (!first) return []
  return [
    {
      file,
      definition: { kind: 'constant', name: first[0], from: first.index, to: first.index + first[0].length },
    },
  ]
}

export async function resolveSymbol(
  target: SymbolRef,
  origin: Source,
  context: Context,
): Promise<Destination[]> {
  const { load, read, list, check } = context
  const seen = new Set<string>()

  async function exported(file: Source, ref: SymbolRef, depth: number): Promise<Destination[]> {
    check()
    if (depth > 16) return []
    const info = file.index.module
    const language = languageFor(file.path)
    if (!info || !language) return []
    if (ref.name === '*' && !ref.owner) return firstDeclaration(file)
    const key = ref.owner ?? ref.name
    const value = info.exports.get(key)
    const name = value?.name ?? key
    const mapped = value?.module ? value : info.imports.get(name)
    if (mapped?.module && (!isWeb(language) || value)) {
      const remote = ref.owner
        ? { ...mapped, name: ref.name, owner: mapped.name === '*' ? undefined : mapped.name }
        : mapped
      const next = await follow(file, remote, depth + 1)
      if (next.length) return next
    }
    if (!isWeb(language) || value) {
      const result = definitions(file, ref.owner ? { ...ref, owner: name } : { ...ref, name })
      if (result.length) return result
    }
    // export * from does not include the default export.
    if (key !== 'default') {
      for (const module of info.stars) {
        const result = await follow(file, { ...ref, module }, depth + 1)
        if (result.length) return result
      }
    }
    return []
  }

  async function follow(from: Source, ref: SymbolRef, depth: number): Promise<Destination[]> {
    check()
    const spec = ref.module
    const language = languageFor(from.path)
    if (!language || depth > 16) return []
    const id = JSON.stringify([from.path, spec, ref.owner, ref.name])
    if (seen.has(id)) return []
    seen.add(id)
    if (!spec) {
      const local = definitions(from, ref, from === origin ? context.position : undefined)
      if (local.length) return local
    }

    if (language === 'java' || language === 'csharp') {
      for (const candidate of classPaths(from, ref)) {
        const file = await load(candidate.path)
        if (!file || (file.index.module?.namespace ?? '') !== candidate.namespace) continue
        const hits = definitions(file, { ...ref, owner: candidate.owner })
        if (hits.length) return hits
      }
      return []
    }
    if (!spec)
      for (const module of from.index.module?.stars ?? []) {
        const results = await follow(from, { ...ref, module }, depth + 1)
        if (results.length) return results
      }
    if (language === 'go') {
      const folder = await goFolder(from.path, spec, read)
      if (folder === null || !list) return []
      const files = await list(folder || '.')
      for (const name of files
        .filter((name) => /^[^/\\]+\.go$/.test(name) && !name.endsWith('_test.go'))
        .slice(0, 32)) {
        const path = join(folder, name)
        if (!path || path === from.path) continue
        const file = await load(path)
        if (!file || (!spec && file.index.module?.namespace !== from.index.module?.namespace)) continue
        const hits = ref.name === '*' ? firstDeclaration(file) : definitions(file, ref)
        if (hits.length) return hits
      }
      return []
    }
    if (!spec) return []
    if (isWeb(language)) {
      for await (const path of webPaths(from.path, spec, read)) {
        const file = await load(path)
        if (file) return exported(file, ref, depth)
      }
      return []
    }
    if (language === 'python' || language === 'rust') {
      const paths = language === 'python' ? pythonPaths : rustPaths
      for (const path of paths(from.path, spec)) {
        const file = await load(path)
        if (!file) continue
        const hits = await exported(file, ref, depth)
        if (hits.length) return hits
        break
      }
      // A from/use import can itself be a submodule. For example, after
      // "from . import orders", orders.total lives in orders.py.
      const sub = ref.owner ?? ref.name
      if (!/^[\p{L}_][\p{L}\d_]*$/u.test(sub)) return []
      const suffix = language === 'rust' ? '::' : spec.endsWith('.') ? '' : '.'
      for (const path of paths(from.path, spec + suffix + sub)) {
        const file = await load(path)
        if (!file) continue
        return ref.owner ? exported(file, { ...ref, owner: undefined }, depth) : firstDeclaration(file)
      }
    }
    return []
  }
  return follow(origin, target, 0)
}
