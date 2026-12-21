import type { SyntaxNode } from '@lezer/common'
import type { Language } from '../languages.ts'
import type { Definition, Index, Link, ModuleInfo, Span, SymbolRef } from '../symbols.ts'

export type Node = SyntaxNode
export function children(node: Node | null) {
  const result: Node[] = []
  for (let child = node?.firstChild; child; child = child.nextSibling) {
    if (!child.type.isError && !child.name.includes('Comment')) result.push(child)
  }
  return result
}

export function ancestor(node: Node, ...names: string[]) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (names.includes(parent.name)) return parent
  }
  return null
}

export function walk(root: Node, visit: (node: Node) => boolean | void) {
  // Iterative to keep even long, partially typed expressions off the JS stack.
  let current: Node | null = root
  while (current) {
    const descend = visit(current) !== false
    if (descend && current.firstChild) {
      current = current.firstChild
      continue
    }
    while (current && !current.nextSibling) current = current.parent
    current = current?.nextSibling ?? null
  }
}

export const range = ({ from, to }: Span): Span => ({ from, to })
export const ref = (name: string, module?: string, owner?: string): SymbolRef => ({
  kind: 'symbol',
  name,
  module,
  owner,
})
export const contains = (span: Span, pos: number) => span.from <= pos && pos < span.to
export const selfNames = new Set(['this', 'self', 'cls', 'Self', 'super', 'base'])

type Binding = { scope: Span; names: string[] }
type Reference = { span: Span; path: string[]; owner?: string; call: boolean }

// Each front end supplies definitions, imports, lexical bindings and uses.
// Resolve uses after walking the tree, including imports below their use and
// methods on fields declared later in the class.
export class Indexer {
  language: Language
  source: string
  info: ModuleInfo = { imports: new Map(), exports: new Map(), stars: [], statics: [] }
  private bindings = new Map<string, Binding[]>()
  private definitions: Definition[] = []
  private local = new Set<string>()
  private uses: Reference[] = []
  private links = new Map<number, Link>()
  constructor(source: string, language: Language) {
    this.source = source
    this.language = language
  }

  text = (node: Span | null | undefined) => (node ? this.source.slice(node.from, node.to) : '')
  literal(node: Span | null | undefined) {
    const value = this.text(node)
    return value.length >= 2 && ['"', "'", '`'].includes(value[0]!) && value[0] === value.at(-1)
      ? value.slice(1, -1)
      : ''
  }
  define(at: Span | null, kind: Definition['kind'], owner?: string, name = this.text(at), scope?: Span) {
    if (!at || !name || at.from >= at.to) return
    this.definitions.push({ ...range(at), kind, name, owner, scope: scope && range(scope) })
    this.local.add(owner ? owner + '.' + name : name)
  }
  link(at: Span | null | undefined, target: SymbolRef) {
    if (!at || !target.name || at.from >= at.to) return
    this.links.set(at.from, { ...range(at), target })
  }
  bind(at: Span | null, target: SymbolRef, local = this.text(at)) {
    if (!local || !target.name) return
    this.info.imports.set(local, target)
    this.link(at, target)
  }
  type(name: string, names: string[], scope?: Span | null) {
    if (!name) return
    const list = this.bindings.get(name) ?? []
    list.push({ scope: scope ? range(scope) : { from: 0, to: this.source.length }, names })
    this.bindings.set(name, list)
  }
  use(at: Span | null, path: string[], owner?: string, call = false) {
    if (!at || path.length === 0 || path.some((p) => !p) || path.length > 16) return
    this.uses.push({ span: range(at), path, owner, call })
  }

  private boundType(name: string, pos: number) {
    const bindings = this.bindings.get(name)
    if (!bindings) return
    let best: Binding | undefined
    for (const entry of bindings) {
      if (
        contains(entry.scope, pos) &&
        (!best || entry.scope.to - entry.scope.from <= best.scope.to - best.scope.from)
      )
        best = entry
    }
    return best?.names
  }

  private resolve({ path, span, owner, call }: Reference): SymbolRef | undefined {
    const first = path[0]!,
      last = path.at(-1)!
    let names = path
    const self = selfNames.has(first)
    if (self && owner) {
      if (names.length === 1) return ref(owner)
      names = [owner, ...names.slice(1)]
    }
    const field = owner && !self ? this.boundType(owner + '.' + first, span.from) : undefined
    const binding = !self ? (this.boundType(first, span.from) ?? field) : undefined
    if (binding) {
      if (names.length === 1) return this.local.has(first) && call ? ref(first) : undefined
      if (!binding.length) return
      names = [...binding, ...names.slice(1)]
    }
    if (names.length >= 3) {
      const prop = this.boundType(names[0] + '.' + names[1], span.from)
      if (prop?.length) names = [...prop, ...names.slice(2)]
    }
    // A dotted Python import may keep its full name, e.g. import a.b.
    for (let i = names.length; i > 0; i--) {
      const imported = this.info.imports.get(names.slice(0, i).join('.'))
      if (!imported) continue
      const rest = names.slice(i)
      if (!rest.length) return imported
      if (imported.name === '*') {
        if (rest.length === 1) return ref(last, imported.module)
        if (rest.length === 2) return ref(last, imported.module, rest[0])
        return
      }
      if (rest.length === 1) return ref(last, imported.module, imported.name)
      return
    }
    if (names.length === 1) {
      if (owner && this.local.has(owner + '.' + last)) return ref(last, undefined, owner)
      if (
        this.local.has(last) ||
        this.info.stars.length ||
        this.info.statics.length ||
        this.language === 'go' ||
        this.language === 'java' ||
        this.language === 'csharp'
      )
        return ref(last)
      return
    }
    if (this.language === 'rust') {
      // Scoped function, associated function or a path beginning at crate.
      const parent = names.at(-2)!
      const isType = /^\p{Lu}/u.test(parent)
      const module = names.slice(0, isType ? -2 : -1).join('::')
      return ref(last, module || undefined, isType ? parent : undefined)
    }
    if (
      (this.language === 'java' || this.language === 'csharp') &&
      names.length > 2 &&
      /^\p{Lu}/u.test(names.at(-2)!)
    ) {
      return ref(last, names.slice(0, -1).join('.'), names.at(-2))
    }
    if (
      names.length === 2 &&
      (this.local.has(names[0]!) ||
        this.local.has(names.join('.')) ||
        self ||
        binding ||
        /^\p{Lu}/u.test(names[0]!))
    ) {
      return ref(last, undefined, names[0])
    }
  }

  finish(): Index {
    for (const use of this.uses) {
      if (this.links.has(use.span.from)) continue
      const target = this.resolve(use)
      if (target) this.link(use.span, target)
    }
    const links = [...this.links.values()].sort((a, b) => a.from - b.from)
    return { definitions: this.definitions, links, module: this.info }
  }
}
