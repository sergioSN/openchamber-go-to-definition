import { parse } from 'jsonc-parser'
import { relativePath } from '../composer.ts'
import { isWeb, languageFor } from '../languages.ts'
import type { ReadFile, SymbolRef, Source } from '../symbols.ts'

export const dirname = (file: string) => file.split('/').slice(0, -1).join('/')
const webFile = (name: string) => {
  const lang = languageFor(name)
  return lang && isWeb(lang)
}

// Unlike Composer paths, source imports may legitimately ascend a directory.
// Collapse them here and never send a parent segment or absolute path to the host.
export function join(...parts: string[]): string | null {
  const path: string[] = []
  for (const part of parts) {
    if (/^(?:\/|~)|[:\\\x00-\x1f]/.test(part)) return null
    for (const segment of part.split('/')) {
      if (segment === '..') {
        if (!path.length) return null
        path.pop()
      } else if (segment && segment !== '.') {
        if (segment.toLowerCase() === '.git' || segment.startsWith('~')) return null
        path.push(segment)
      }
    }
  }
  return relativePath(...path)
}

function roots(from: string) {
  const paths = new Set<string>()
  let base = dirname(from)
  for (let i = 0; base && i < 9; i++) {
    paths.add(base)
    base = dirname(base)
  }
  paths.add('')
  return paths
}

const webExts = ['ts', 'tsx', 'js', 'jsx', 'vue', 'mts', 'mjs', 'cts', 'cjs', 'd.ts']
function* webFiles(base: string | null, source: string) {
  if (base === null) return
  const ext = source.split('.').at(-1)?.toLowerCase()
  if (webFile(base)) {
    // NodeNext imports use .js even in the .ts source. Prefer the actual
    // source over a generated JS sibling when navigating from TypeScript.
    const ts = /\.(?:[cm]?ts|tsx|vue)$/i.test(source)
    if (!ts) yield base
    const replace = base.replace(/\.[cm]?jsx?$/i, '')
    if (replace !== base) {
      const ext = base.slice(replace.length + 1)
      yield replace + '.' + ext.replace('js', 'ts')
      if (ext === 'js') yield replace + '.tsx'
      if (ext === 'js') yield replace + '.d.ts'
    }
    if (ts) yield base
    return
  }
  const suffixes = ext && webExts.includes(ext) && ext !== 'vue' ? [...new Set([ext, ...webExts])] : webExts
  for (const stem of [base, join(base, 'index')]) {
    if (stem) for (const suffix of suffixes) yield stem + '.' + suffix
  }
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}
function* aliases(result: Record<string, unknown>, base: string, spec: string) {
  const options = object(result.compilerOptions)
  const dir = typeof options.baseUrl === 'string' ? join(base, options.baseUrl) : base
  if (dir === null) return
  // Match exact aliases before the most specific wildcard. Only the best
  // pattern's alternatives participate, as in TypeScript's path mapping.
  const paths = Object.entries(object(options.paths)).sort(([a], [b]) =>
    a === spec ? -1 : b === spec ? 1 : b.indexOf('*') - a.indexOf('*'),
  )
  for (const [key, targets] of paths) {
    const wildcard = key.indexOf('*')
    if (
      wildcard < 0
        ? key !== spec
        : spec.length < key.length - 1 ||
          !spec.startsWith(key.slice(0, wildcard)) ||
          !spec.endsWith(key.slice(wildcard + 1))
    )
      continue
    if (!Array.isArray(targets)) continue
    const capture = wildcard < 0 ? '' : spec.slice(wildcard, spec.length - key.length + wildcard + 1)
    for (const target of targets.slice(0, 5))
      if (typeof target === 'string')
        yield join(
          dir,
          target.replace('*', () => capture),
        )
    break
  }
  if (typeof options.baseUrl === 'string') yield join(dir, spec)
}

// Vite-style roots often contain only references to tsconfig.app.json.
// Follow a bounded number of local JSON files. Never resolve an npm package,
// load executable config, or reuse paths relative to a different directory.
async function* configuredPaths(
  raw: string,
  file: string,
  spec: string,
  read: ReadFile,
  seen: Set<string>,
): AsyncGenerator<string | null> {
  if (seen.has(file) || seen.size >= 6) return
  seen.add(file)
  const config = object(parse(raw)),
    base = dirname(file)
  yield* aliases(config, base, spec)
  const options = object(config.compilerOptions)
  if (options.paths) return
  const parents = Array.isArray(config.extends) ? config.extends.slice(-3).reverse() : [config.extends]
  const refs = Array.isArray(config.references)
    ? config.references.slice(0, 4).map((ref) => object(ref).path)
    : []
  for (const name of [...parents, ...refs]) {
    if (typeof name !== 'string' || name.length > 512 || !/^\.{1,2}\//.test(name)) continue
    const path = join(
      base,
      name.endsWith('.json') ? name : refs.includes(name) ? name + '/tsconfig.json' : name + '.json',
    )
    if (!path || seen.has(path) || seen.size >= 6) continue
    const data = await read(path)
    if (data) yield* configuredPaths(data, path, spec, read, seen)
    else seen.add(path)
  }
}

export async function* webPaths(from: string, spec: string, read: ReadFile) {
  if (!spec || spec.length > 1024 || /[:\\\x00-\x1f?#]/.test(spec) || spec.startsWith('/')) return
  if (/^[@~]\/\./.test(spec)) return
  if (/^\.{1,2}(?:\/|$)/.test(spec)) {
    yield* webFiles(join(dirname(from), spec), from)
    return
  }
  // An alias must match a real local path. Never fetch npm packages or URLs.
  for (const dir of roots(from)) {
    const ts = join(dir, 'tsconfig.json'),
      js = join(dir, 'jsconfig.json')
    const tsData = ts && (await read(ts))
    const file = tsData ? ts : js
    const config = tsData || (js && (await read(js)))
    if (!config || !file) continue
    for await (const base of configuredPaths(config, file, spec, read, new Set())) yield* webFiles(base, from)
    break
  }
  if (/^[@~]\//.test(spec)) {
    const segments = from.split('/')
    const src = segments.lastIndexOf('src')
    const root = src >= 0 ? segments.slice(0, src + 1).join('/') : 'src'
    yield* webFiles(join(root, spec.slice(2)), from)
  }
}

// Python resolves names from the package or source root, with one dot for
// the current package and each additional dot for its parent.
export function* pythonPaths(from: string, spec: string) {
  if (!/^\.*[\p{L}\d_]*(?:\.[\p{L}\d_]+)*$/u.test(spec) || !spec || spec.length > 512) return
  const dots = spec.match(/^\.+/)?.[0].length ?? 0
  const path = spec.slice(dots).replaceAll('.', '/')
  const src = from.split('/').lastIndexOf('src')
  const locations = dots
    ? [join(dirname(from), '../'.repeat(dots - 1))]
    : new Set([
        src >= 0
          ? from
              .split('/')
              .slice(0, src + 1)
              .join('/')
          : '',
        '',
        'src',
        dirname(from),
      ])
  for (const root of locations) {
    if (root === null) continue
    const base = join(root, path)
    if (base === null) continue
    if (path && base) {
      yield base + '.py'
      yield base + '.pyi'
    }
    for (const init of ['__init__.py', '__init__.pyi']) {
      const file = join(base, init)
      if (file) yield file
    }
  }
}

export function* rustPaths(from: string, spec: string) {
  const parts = spec.split('::')
  if (parts.some((part) => !/^[_\p{L}][_\p{L}\d]*$/u.test(part))) return
  const dir = dirname(from)
  const file = from.split('/').at(-1)!.slice(0, -3)
  const src = from.split('/').lastIndexOf('src')
  const base =
    src >= 0
      ? from
          .split('/')
          .slice(0, src + 1)
          .join('/')
      : ''
  const here = ['lib', 'main', 'mod'].includes(file) ? dir : join(dir, file)
  if (here === null) return
  const locations = new Set<string>()
  if (parts[0] === 'crate') {
    parts.shift()
    locations.add(base)
  } else if (parts[0] === 'super') {
    let path = here
    while (parts[0] === 'super') {
      if (!path || path === base) return
      parts.shift()
      path = dirname(path)
    }
    locations.add(path)
  } else {
    if (parts[0] === 'self') parts.shift()
    else locations.add(base)
    locations.add(here)
  }
  for (const root of locations) {
    const path = join(root, ...parts)
    if (path === null) continue
    if (path === base) {
      for (const entry of ['lib.rs', 'main.rs']) yield join(base, entry)!
    } else if (path) yield path + '.rs'
    if (path) yield join(path, 'mod.rs')!
  }
}

export async function goFolder(from: string, spec: string | undefined, read: ReadFile) {
  if (!spec) return dirname(from)
  if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(spec) || spec.split('/').some((s) => s === '.' || s === '..'))
    return null
  for (const base of roots(from)) {
    const path = join(base, 'go.mod')
    const config = path && (await read(path))
    const module = config && /^\s*module\s+"?([^"\s]+)/m.exec(config)?.[1]
    if (!module) continue
    return spec === module
      ? base
      : spec.startsWith(module + '/')
        ? join(base, spec.slice(module.length + 1))
        : null
  }
  return join(spec)
}

type ClassPath = { path: string; namespace: string; owner?: string }

// Java package roots and .NET project folders can both be nested. Prefer the
// source root implied by the caller's declared namespace and verify the
// destination's declaration and namespace separately after parsing.
export function* classPaths(file: Source, target: SymbolRef): Generator<ClassPath> {
  const java = languageFor(file.path) === 'java'
  const end = java ? '.java' : '.cs'
  const dir = dirname(file.path)
  const info = file.index.module
  const ns = info?.namespace ?? ''
  const type = target.owner ?? target.name
  const specs: { name: string; owner?: string }[] = []
  if (target.module) specs.push({ name: target.module, owner: target.owner })
  else {
    for (const prefix of new Set([ns, ...(info?.stars ?? [])]))
      specs.push({ name: prefix ? prefix + '.' + type : type, owner: target.owner })
    if (!target.owner)
      for (const full of info?.statics ?? []) specs.push({ name: full, owner: full.split('.').at(-1) })
  }
  const seen = new Set<string>()
  for (const { name, owner } of specs) {
    if (!/^[\p{L}_$][\p{L}\d_$]*(?:\.[\p{L}_$][\p{L}\d_$]*)*$/u.test(name)) continue
    const parts = name.split('.')
    const leaf = parts.pop()!
    const namespace = parts.join('.')
    const folders = new Set<string | null>()
    if (namespace === ns) folders.add(dir)
    const current = ns ? ns.split('.') : []
    const path = dir ? dir.split('/') : []
    for (let i = 0; i <= current.length; i++) {
      const suffix = current.slice(i)
      if (suffix.length > path.length || suffix.some((p, j) => path[path.length - suffix.length + j] !== p))
        continue
      const root = path.slice(0, path.length - suffix.length).join('/')
      if (current.slice(0, i).every((p, j) => parts[j] === p)) folders.add(join(root, ...parts.slice(i)))
      if (!java) folders.add(join(root, ...parts))
    }
    if (java) {
      const match = file.path.match(/^(.*?)src\/(?:test|main)\/java\//)
      for (const root of new Set([
        (match?.[1] ?? '') + 'src/main/java',
        'src/main/java',
        'src/test/java',
        'src',
        '',
      ]))
        folders.add(join(root, ...parts))
    } else {
      for (const root of ['', 'src']) {
        folders.add(join(root, ...parts))
        folders.add(join(root, ...parts.slice(1)))
        if (parts.length > 1) folders.add(join(root, namespace))
      }
    }
    for (const folder of folders) {
      const file = folder !== null && join(folder, leaf + end)
      if (!file || seen.has(file + '|' + namespace)) continue
      seen.add(file + '|' + namespace)
      yield { path: file, namespace, owner }
    }
  }
}
