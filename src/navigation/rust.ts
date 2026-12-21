import { parser } from '@lezer/rust'
import { ancestor, children, Indexer, ref, walk, type Node } from './indexer.ts'

export function rust(b: Indexer) {
  const { text } = b
  const root = parser.parse(b.source).topNode
  const path = (n: Node) =>
    children(n).filter((c) => c.name !== '::' && c.name !== 'Vis' && c.name !== 'use' && c.name !== ';')
  const ownerOf = (n: Node) => {
    const impl = ancestor(n, 'ImplItem', 'TraitItem')
    const type = impl?.getChild('DeclarationList')?.prevSibling
    return text(type?.getChild('TypeIdentifier') ?? type) || undefined
  }
  function importPath(n: Node, prefix: string[], pub: boolean, alias: Node | null = null) {
    if (n.name === 'ScopedUseList') {
      const list = n.getChild('UseList')
      const head = path(n)
        .filter((p) => p.name !== 'UseList')
        .map(text)
      if (list) importPath(list, [...prefix, ...head], pub)
      return
    }
    if (n.name === 'UseList' || n.name === 'UseDeclaration') {
      for (const entry of path(n)) {
        if (!['{', ',', '}'].includes(entry.name)) importPath(entry, prefix, pub)
      }
      return
    }
    if (n.name === 'UseAsClause' && n.firstChild) {
      importPath(n.firstChild, prefix, pub, n.getChild('BoundIdentifier'))
      return
    }
    if (n.name === 'UseWildcard') {
      b.info.stars.push([...prefix, ...path(n).map(text)].join('::'))
      return
    }
    const names = n.name === 'ScopedIdentifier' ? path(n) : [n]
    const leaf = names.at(-1)
    if (!leaf) return
    const parts = [...prefix, ...names.map(text)]
    const target =
      parts.at(-1) === 'self'
        ? ref('*', parts.slice(0, -1).join('::'))
        : ref(parts.at(-1)!, parts.slice(0, -1).join('::') || 'crate')
    const local = text(alias) || (text(leaf) === 'self' ? prefix.at(-1) : text(leaf))
    if (local) {
      b.bind(alias ?? leaf, target, local)
      b.link(leaf, target)
      if (pub) b.info.exports.set(local, target)
    }
  }
  function expr(n: Node | null, depth = 0): string[] {
    if (!n || depth > 12) return []
    if (['Identifier', 'TypeIdentifier', 'ScopeIdentifier', 'self', 'super', 'crate'].includes(n.name))
      return [text(n)]
    if (n.name === 'ScopedIdentifier' || n.name === 'ScopedTypeIdentifier') return path(n).map(text)
    if (n.name === 'ReferenceType') return expr(n.lastChild, depth + 1)
    if (n.name === 'StructExpression' || n.name === 'GenericType') return expr(n.firstChild, depth + 1)
    if (n.name === 'CallExpression') {
      const names = expr(n.firstChild, depth + 1)
      if (['new', 'default', 'from', 'try_from'].includes(names.at(-1) ?? '')) return names.slice(0, -1)
    }
    if (n.name === 'FieldExpression') {
      const receiver = expr(n.firstChild, depth + 1)
      if (receiver.length) return [...receiver, text(n.lastChild)]
    }
    return []
  }
  walk(root, (n) => {
    const parent = n.parent
    if (n.name === 'UseDeclaration') {
      importPath(n, [], !!n.getChild('Vis'))
      return false
    }
    if (n.name === 'ModItem' && !n.getChild('DeclarationList')) {
      const name = n.getChild('BoundIdentifier')
      b.bind(name, ref('*', 'self::' + text(name)))
      return false
    }
    if (['StructItem', 'EnumItem', 'TraitItem', 'TypeItem', 'UnionItem'].includes(n.name))
      b.define(n.getChild('TypeIdentifier'), 'class')
    if (n.name === 'EnumVariant')
      b.define(
        n.getChild('Identifier'),
        'classConstant',
        text(ancestor(n, 'EnumItem')?.getChild('TypeIdentifier')),
      )
    if (n.name === 'ConstItem' || n.name === 'StaticItem')
      b.define(n.getChild('BoundIdentifier') ?? n.getChild('Identifier'), 'constant', ownerOf(n))
    if (n.name === 'FunctionItem') {
      const owner = ownerOf(n)
      b.define(n.getChild('BoundIdentifier'), owner ? 'method' : 'function', owner)
    }
    if (n.name === 'Parameter' || n.name === 'LetDeclaration') {
      const name = n.getChild('BoundIdentifier')
      const scope = ancestor(n, n.name === 'Parameter' ? 'FunctionItem' : 'Block')
      const type = n.getChild(':')?.nextSibling ?? n.getChild('=')?.nextSibling ?? n.lastChild
      if (name) b.type(text(name), expr(type), scope)
    }
    if (n.name === 'FieldDeclaration') {
      const name = n.getChild('FieldIdentifier'),
        owner = text(ancestor(n, 'StructItem')?.getChild('TypeIdentifier'))
      if (name && owner) {
        b.define(name, 'property', owner)
        b.type(owner + '.' + text(name), expr(n.lastChild))
      }
    }
    if (n.name === 'ScopedIdentifier' || n.name === 'ScopedTypeIdentifier' || n.name === 'FieldExpression') {
      b.use(n.lastChild, expr(n), ownerOf(n), parent?.name === 'CallExpression')
    }
    if (
      n.name === 'ScopeIdentifier' ||
      n.name === 'TypeIdentifier' ||
      (n.name === 'Identifier' && parent?.name !== 'ScopedIdentifier')
    ) {
      if (
        n.name === 'TypeIdentifier' &&
        ['StructItem', 'EnumItem', 'TraitItem', 'TypeItem'].includes(parent?.name ?? '')
      )
        return
      b.use(n, [text(n)], ownerOf(n), parent?.name === 'CallExpression')
    }
  })
}
