import type { GlobalKind, ListFiles, ReadFile } from './symbols.ts'

type Rule = { prefix: string; directory: string; base: string }
type Layout = { rules: Rule[]; files: string[]; classmap: string[] }
const empty = (): Layout => ({ rules: [], files: [], classmap: [] })

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

function strings(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).filter((v): v is string => typeof v === 'string')
}

/** No absolute paths, streams, parent traversal or platform-specific separators. */
export function relativePath(...parts: string[]): string | null {
  const segments: string[] = []
  for (const part of parts) {
    if (/^(?:\/|~)|[:\\\x00-\x1f]/.test(part)) return null
    for (const s of part.split('/')) {
      if (!s || s === '.') continue
      if (s === '..' || s.toLowerCase() === '.git') return null
      segments.push(s)
    }
  }
  const path = segments.join('/')
  return path.length <= 1024 ? path : null
}

export function projectFile(path: string, root: string | null): string | null {
  const normalized = path.replaceAll('\\', '/')
  const base = root ? root.replaceAll('\\', '/').replace(/\/+$/, '') + '/' : null
  const pathInProject = relativePath(
    base && normalized.startsWith(base) ? normalized.slice(base.length) : normalized,
  )
  return pathInProject || null
}

function extend(layout: Layout, base: string, autoload: unknown) {
  const config = object(autoload)
  for (const [prefix, paths] of Object.entries(object(config['psr-4']))) {
    for (const path of strings(paths)) {
      const directory = relativePath(base, path)
      if (directory !== null) layout.rules.push({ prefix, directory, base })
    }
  }
  for (const kind of ['files', 'classmap'] as const) {
    for (const path of strings(config[kind])) {
      const file = relativePath(base, path)
      if (file !== null && (kind === 'classmap' || /\.php$/i.test(file))) layout[kind].push(file)
    }
  }
}

function json(content: string): unknown {
  try {
    return JSON.parse(content.replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

function mapped(layout: Layout, kind: GlobalKind, name: string) {
  const paths = new Set<string>()
  const add = (...parts: string[]) => {
    const path = relativePath(...parts)
    if (path && /\.php$/i.test(path)) paths.add(path)
  }
  if (kind !== 'class') for (const file of layout.files) add(file)
  const rules = layout.rules
    .filter((r) => name.startsWith(r.prefix))
    .sort((a, b) => b.prefix.length - a.prefix.length)
  for (const rule of rules) {
    const suffix = name.slice(rule.prefix.length).replaceAll('\\', '/')
    if (!suffix) continue
    add(rule.directory, suffix + '.php')
    if (kind !== 'class') {
      const directory = suffix.split('/').slice(0, -1).join('/')
      add(rule.directory, directory, 'functions.php')
      add(rule.directory, directory, 'helpers.php')
    }
  }
  for (const entry of layout.classmap) {
    if (/\.php$/i.test(entry)) add(entry)
    else add(entry, name.split('\\').at(-1) + '.php')
  }
  return [...paths]
}

function conventional(base: string, from: string, kind: GlobalKind, name: string) {
  const parts = name.split('\\')
  const leaf = parts.at(-1)!
  const path = parts.join('/')
  const short = parts.slice(1).join('/') || leaf
  const nearby = from.split('/').slice(0, -1).join('/')
  const candidates = [
    relativePath(nearby, leaf + '.php'),
    relativePath(base, path + '.php'),
    relativePath(base, 'src', short + '.php'),
    relativePath(base, 'app', short + '.php'),
    relativePath(base, 'src', path + '.php'),
  ]
  if (kind !== 'class') {
    const subdir = parts.slice(1, -1).join('/')
    for (const file of ['functions.php', 'helpers.php']) {
      candidates.push(
        relativePath(nearby, file),
        relativePath(base, file),
        relativePath(base, 'src', subdir, file),
        relativePath(base, 'app', subdir, file),
        relativePath(base, 'src', file),
        relativePath(base, 'app', file),
      )
    }
  }
  return [...new Set(candidates.filter((path): path is string => !!path))]
}

/** One lookup uses one snapshot of Composer metadata. No PHP is executed. */
export class Composer {
  private read: ReadFile
  private from: string
  private project?: Promise<{ layout: Layout; base: string; vendor: string | null }>
  private packages?: Promise<Layout>

  constructor(read: ReadFile, from: string) {
    this.read = read
    this.from = from
  }

  private async load() {
    const layout = empty()
    const dirs = this.from.split('/').slice(0, -1)
    // Prefer the nearest package for monorepos. Always consider the project root.
    const vendorAt = dirs.lastIndexOf('vendor')
    if (vendorAt >= 0) dirs.length = vendorAt
    const bases: string[] = []
    while (dirs.length && bases.length < 10) {
      bases.push(dirs.join('/'))
      dirs.pop()
    }
    bases.push('')
    for (const base of bases) {
      const path = relativePath(base, 'composer.json')
      if (!path) continue
      const content = await this.read(path)
      if (!content) continue
      const parsed = json(content)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue
      const manifest = object(parsed)
      extend(layout, base, manifest.autoload)
      extend(layout, base, manifest['autoload-dev'])
      const vendor = object(manifest.config)['vendor-dir']
      return { layout, base, vendor: relativePath(base, typeof vendor === 'string' ? vendor : 'vendor') }
    }
    return { layout, base: '', vendor: 'vendor' }
  }

  private async installed(vendor: string) {
    const layout = empty()
    const path = relativePath(vendor, 'composer/installed.json')
    if (!path) return layout
    const text = await this.read(path)
    if (!text) return layout
    const data = json(text)
    const packages = Array.isArray(data) ? data : object(data).packages
    if (!Array.isArray(packages)) return layout
    for (const pkg of packages) {
      const { name, autoload } = object(pkg)
      if (typeof name !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(name)) continue
      const base = relativePath(vendor, name)
      if (base) extend(layout, base, autoload)
    }
    return layout
  }

  // PHP functions have no filename requirement. As a last resort look only
  // in the matching namespace, never the whole project or a vendor tree.
  private async *siblings(layout: Layout, name: string, list: ListFiles) {
    const directories = new Set<string>()
    for (const { prefix, directory } of layout.rules) {
      if (!name.startsWith(prefix)) continue
      const suffix = name.slice(prefix.length).split('\\').slice(0, -1).join('/')
      const path = relativePath(directory, suffix)
      if (path !== null) directories.add(path)
    }
    let remaining = 24
    for (const dir of [...directories].slice(0, 3)) {
      for (const basename of await list(dir || '.')) {
        if (basename.includes('/') || !/\.php$/i.test(basename)) continue
        const path = relativePath(dir, basename)
        if (path) {
          yield path
          if (!--remaining) return
        }
      }
    }
  }

  async *candidates(kind: GlobalKind, name: string, list?: ListFiles) {
    const { layout, base, vendor } = await (this.project ??= this.load())
    yield* mapped(layout, kind, name)
    // Avoid loading a large dependency list on successful first-party jumps.
    if (list && kind !== 'class' && name.includes('\\')) yield* this.siblings(layout, name, list)
    yield* conventional(base, this.from, kind, name)
    if (vendor !== null) {
      const packages = await (this.packages ??= this.installed(vendor))
      // Composer can list hundreds of dependency bootstrap files. Only inspect
      // those in packages declaring a matching namespace for this symbol.
      if (kind !== 'class') {
        const dirs = packages.rules.filter((r) => name.startsWith(r.prefix)).map((r) => r.base)
        const files = packages.files.filter((f) => dirs.some((d) => d && f.startsWith(d + '/')))
        yield* mapped({ ...packages, files, classmap: [] }, kind, name)
      } else {
        yield* mapped({ ...packages, classmap: [] }, kind, name)
      }
    }
  }
}
