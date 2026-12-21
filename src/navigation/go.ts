import { parser } from '@lezer/go'
import { ancestor, Indexer, ref, walk, type Node } from './indexer.ts'

export function go(b: Indexer) {
  const { text } = b
  const root = parser.parse(b.source).topNode
  b.info.namespace = text(root.getChild('PackageClause')?.getChild('DefName'))
  function expr(n: Node | null, depth = 0): string[] {
    if (!n || depth > 10) return []
    if (n.name === 'TypeName' || n.name === 'VariableName') return [text(n)]
    if (n.name === 'SelectorExpr' || n.name === 'QualifiedType') {
      const left = expr(n.firstChild, depth + 1)
      if (left.length) return [...left, text(n.lastChild)]
    }
    if (n.name === 'PointerType' || n.name === 'UnaryExp') return expr(n.lastChild, depth + 1)
    if (n.name === 'TypedLiteral') return expr(n.firstChild, depth + 1)
    return []
  }
  walk(root, (n) => {
    const parent = n.parent
    if (n.name === 'ImportSpec') {
      const path = n.getChild('String')
      const module = b.literal(path)
      if (!module) return false
      const local = n.getChild('DefName')
      const alias =
        text(local) ||
        module
          .replace(/\/v\d+$/, '')
          .split('/')
          .at(-1)!
      if (text(n.firstChild) === '.') b.info.stars.push(module)
      else if (alias !== '_') b.bind(local ?? path, ref('*', module), alias)
      return false
    }
    if (n.name === 'TypeSpec') b.define(n.getChild('DefName'), 'class')
    if (n.name === 'MethodDecl') {
      const receiver = n.getChild('Parameters')?.getChild('Parameter')
      const owner = expr(receiver?.lastChild ?? null).at(-1)
      if (owner) b.define(n.getChild('FieldName'), 'method', owner)
    }
    if (n.name === 'FunctionDecl') b.define(n.getChild('DefName'), 'function')
    if (n.name === 'FieldDecl') {
      const owner = text(ancestor(n, 'TypeSpec')?.getChild('DefName'))
      for (const field of n.getChildren('FieldName')) {
        b.define(field, 'property', owner)
        b.type(owner + '.' + text(field), expr(n.lastChild))
      }
    }
    if (['Parameter', 'VarDecl', 'VarSpec', 'ConstSpec'].includes(n.name)) {
      const scope = ancestor(n, 'FunctionDecl', 'MethodDecl', 'FunctionLiteral') ?? undefined
      for (const name of n.getChildren('DefName')) {
        if (n.name !== 'Parameter') b.define(name, 'constant', undefined, text(name), scope)
        b.type(text(name), expr(n.lastChild), scope)
      }
    }
    if (
      n.name === 'TypeName' ||
      n.name === 'VariableName' ||
      (n.name === 'FieldName' && parent?.name === 'SelectorExpr')
    ) {
      const path =
        parent &&
        (parent.name === 'SelectorExpr' || parent.name === 'QualifiedType') &&
        parent.lastChild?.from === n.from
          ? expr(parent)
          : [text(n)]
      if (
        n.name === 'TypeName' ||
        parent?.name === 'CallExpr' ||
        parent?.name === 'QualifiedType' ||
        parent?.name === 'SelectorExpr'
      )
        b.use(n, path, undefined, parent?.name === 'CallExpr')
    }
  })
}
