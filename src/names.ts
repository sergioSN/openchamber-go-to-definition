import { nameOf, node, nodes, span, type Ast } from './php-ast.ts'
import { keyFor, type GlobalKind, type Link, type Target } from './symbols.ts'

const native = new Set([
  'int',
  'float',
  'bool',
  'string',
  'array',
  'callable',
  'iterable',
  'object',
  'resource',
  'mixed',
  'void',
  'never',
  'null',
  'false',
  'true',
  'scalar',
  'numeric',
  'double',
  'boolean',
  'integer',
])

export const classTarget = (name: string): Target => ({ kind: 'class', name })

function join(ns: string, name: string) {
  return ns ? ns + '\\' + name : name
}

/** Imports have separate, per-namespace alias tables in PHP. */
export class Names {
  namespace: string
  aliases = {
    class: new Map<string, string>(),
    constant: new Map<string, string>(),
    function: new Map<string, string>(),
  }

  constructor(ns: string) {
    this.namespace = ns
  }

  qualify(name: string) {
    return join(this.namespace, name)
  }

  addImports(group: Ast, source: string, links: Link[]) {
    for (const item of nodes(group.items)) {
      const type = item.type ?? group.type
      const kind = type === 'function' ? 'function' : type === 'const' ? 'constant' : 'class'
      const leaf = nameOf(item)
      if (!leaf) continue
      const name = join(nameOf(group), leaf).replace(/^\\/, '')
      const alias = nameOf(item.alias) || leaf.split('\\').at(-1)!
      this.aliases[kind].set(keyFor(kind, alias), name)
      const target = { kind, name } satisfies Target
      const range = span(item)
      if (range) {
        const offset = source.slice(range.from, range.to).indexOf(leaf)
        if (offset >= 0) {
          const from = range.from + offset
          links.push({ from, to: from + leaf.length, target })
        }
      }
      const as = span(item.alias)
      if (as) links.push({ ...as, target })
    }
  }

  resolve(kind: GlobalKind, raw: string, relative = false): Target {
    if (raw.startsWith('\\')) return { kind, name: raw.slice(1) }
    if (relative) return { kind, name: this.qualify(raw) }
    const first = raw.split('\\', 1)[0]!
    if (first !== raw) {
      // Qualified functions and constants also expand namespace aliases.
      const prefix = this.aliases.class.get(first.toLowerCase())
      return { kind, name: prefix ? prefix + raw.slice(first.length) : this.qualify(raw) }
    }
    const alias = this.aliases[kind].get(keyFor(kind, raw))
    if (alias) return { kind, name: alias }
    const name = this.qualify(raw)
    if (kind !== 'class' && this.namespace) return { kind, name, fallback: raw }
    return { kind, name }
  }
}

export type Scope = {
  names: Names
  owner?: string
  parent?: string
  variables: Map<string, Target[]>
}

export function typeName(value: unknown, scope: Scope): string {
  const n = node(value)
  if (n?.kind === 'parentreference') return scope.parent ?? ''
  if (n?.kind === 'selfreference' || n?.kind === 'staticreference') return scope.owner ?? ''
  const raw = nameOf(value)
  if (!raw || native.has(raw.toLowerCase())) return ''
  if (/^(self|static|\$this)$/i.test(raw)) return scope.owner ?? ''
  if (/^parent$/i.test(raw)) return scope.parent ?? ''
  return scope.names.resolve('class', raw, n?.resolution === 'rn').name
}

export function typeList(value: unknown, scope: Scope): string[] {
  const type = node(value)
  if (type?.types) return nodes(type.types).flatMap((t) => typeList(t, scope))
  const name = typeName(value, scope)
  return name ? [name] : []
}

export function docTypes(value: string | undefined, scope: Scope) {
  return (value ?? '')
    .replace(/^\?/, '')
    .split(/[|&]/)
    .filter((t) => /^[\\\w\x80-\uFFFF]+$/.test(t))
    .flatMap((t) => typeList(t, scope))
}
