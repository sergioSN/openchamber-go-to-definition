import { parser } from '@lezer/python'
import { ancestor, children, Indexer, ref, walk, type Node } from './indexer.ts'

// Python distinguishes 'import pkg.mod' (which binds pkg.mod) from
// 'from pkg import mod' (which can denote a symbol, a package or a module).
export function python(b: Indexer) {
  const { text } = b
  const root = parser.parse(b.source).topNode
  const ownerOf = (n: Node) => text(ancestor(n, 'ClassDefinition')?.getChild('VariableName')) || undefined
  function expression(n: Node | null, depth = 0): string[] {
    if (!n || depth > 12) return []
    if (n.name === 'VariableName') return [text(n)]
    if (n.name === 'MemberExpression' && n.lastChild?.name === 'PropertyName') {
      const left = expression(n.firstChild, depth + 1)
      if (left.length) return [...left, text(n.lastChild)]
    }
    if (n.name === 'CallExpression') {
      const path = expression(n.firstChild, depth + 1)
      if (/^\p{Lu}/u.test(path.at(-1) ?? '')) return path
    }
    if (n.name === 'TypeDef') return expression(n.lastChild, depth + 1)
    return []
  }
  function imports(n: Node) {
    const tokens = children(n)
    const start = tokens.findIndex((t) => t.name === 'import')
    if (start < 0) return
    const from = start ? tokens.slice(1, start).map(text).join('') : ''
    let group: Node[] = []
    function readGroup() {
      const as = group.findIndex((t) => t.name === 'as')
      const names = as < 0 ? group : group.slice(0, as)
      const remote = names.map(text).join('')
      if (!remote) return
      if (remote === '*') {
        if (from) b.info.stars.push(from)
        return
      }
      const alias = as === -1 ? remote : text(group.at(-1))
      const target = from ? ref(remote, from) : ref('*', remote)
      b.bind(group.at(-1) ?? null, target, alias)
      for (const token of names) if (token.name === 'VariableName') b.link(token, target)
    }
    for (const item of tokens.slice(start + 1)) {
      if (item.name === ',') {
        readGroup()
        group = []
      } else if (item.name !== '(' && item.name !== ')') group.push(item)
    }
    readGroup()
  }

  walk(root, (n) => {
    if (n.name === 'ImportStatement') {
      imports(n)
      return false
    }
    const parent = n.parent
    if (n.name === 'FunctionDefinition' || n.name === 'ClassDefinition') {
      const name = n.getChild('VariableName')
      const scope = ancestor(n, 'FunctionDefinition') ?? undefined
      const owner = n.name === 'FunctionDefinition' && !scope ? ownerOf(n) : undefined
      b.define(
        name,
        n.name === 'ClassDefinition' ? 'class' : owner ? 'method' : 'function',
        owner,
        text(name),
        scope,
      )
    }
    if (n.name === 'ParamList' && parent) {
      for (const id of n.getChildren('VariableName')) {
        if (text(id) === 'self' || text(id) === 'cls') continue
        const type = id.nextSibling?.name === 'TypeDef' ? expression(id.nextSibling) : []
        b.type(text(id), type, parent)
      }
    }
    if (n.name === 'AssignStatement') {
      const left = n.firstChild
      const type = expression(n.getChild('TypeDef') ?? n.lastChild)
      if (left?.name === 'VariableName') {
        const scope = ancestor(n, 'FunctionDefinition') ?? undefined
        b.define(left, 'constant', undefined, text(left), scope)
        if (scope || type.length) b.type(text(left), type, scope)
      } else if (left?.name === 'MemberExpression' && text(left.firstChild) === 'self') {
        const owner = ownerOf(left)
        if (owner && left.lastChild) {
          b.define(left.lastChild, 'property', owner)
          const right = expression(n.lastChild)
          b.type(owner + '.' + text(left.lastChild), type.length ? type : right)
        }
      }
    }
    if (n.name === 'VariableName') {
      if (
        ['FunctionDefinition', 'ClassDefinition', 'ParamList'].includes(parent?.name ?? '') ||
        (parent?.name === 'AssignStatement' && parent.firstChild?.from === n.from)
      )
        return
      b.use(n, [text(n)], ownerOf(n), parent?.name === 'CallExpression')
    }
    if (n.name === 'PropertyName' && parent?.name === 'MemberExpression')
      b.use(n, expression(parent), ownerOf(n), parent.parent?.name === 'CallExpression')
  })
}
