import { parser } from '@lezer/java'
import { ancestor, children, Indexer, ref, walk, type Node } from './indexer.ts'

const classes = [
  'ClassDeclaration',
  'InterfaceDeclaration',
  'RecordDeclaration',
  'EnumDeclaration',
  'AnnotationTypeDeclaration',
]

export function java(b: Indexer) {
  const root = parser.parse(b.source).topNode
  const { text } = b
  const ownerOf = (n: Node) => text(ancestor(n, ...classes)?.getChild('Definition')) || undefined
  function expression(n: Node | null, depth = 0): string[] {
    if (!n || depth > 12) return []
    if (['this', 'super', 'Identifier', 'TypeName', 'Definition'].includes(n.name)) return [text(n)]
    if (n.name === 'ObjectCreationExpression') return expression(n.getChild('TypeName'), depth + 1)
    if (n.name === 'FieldAccess') {
      const left = expression(n.firstChild, depth + 1)
      if (left.length) return [...left, text(n.lastChild)]
    }
    return []
  }
  walk(root, (n) => {
    if (n.name === 'PackageDeclaration' || n.name === 'ImportDeclaration') {
      const section = n.getChild('ScopedIdentifier') ?? n.getChild('Identifier')
      if (!section) return false
      const full = text(section).replace(/\s/g, '')
      const last = section.lastChild ?? section
      if (n.name === 'PackageDeclaration') b.info.namespace = full
      else if (n.getChild('Asterisk')) (n.getChild('static') ? b.info.statics : b.info.stars).push(full)
      else if (n.getChild('static')) {
        const module = full.slice(0, full.lastIndexOf('.'))
        b.bind(last, ref(text(last), module, module.split('.').at(-1)))
      } else b.bind(last, ref(text(last), full))
      return false
    }
    if (classes.includes(n.name)) b.define(n.getChild('Definition'), 'class')
    if (n.name === 'MethodDeclaration') b.define(n.getChild('Definition'), 'method', ownerOf(n))
    if (
      n.name === 'FieldDeclaration' ||
      n.name === 'LocalVariableDeclaration' ||
      n.name === 'FormalParameter'
    ) {
      const owner = ownerOf(n)
      const field = n.name === 'FieldDeclaration'
      const scope = ancestor(n, 'Block', 'MethodDeclaration', 'ConstructorDeclaration') ?? undefined
      for (const entry of n.name === 'FormalParameter' ? [n] : n.getChildren('VariableDeclarator')) {
        const name = entry.getChild('Definition')
        if (!name) continue
        let type = n.getChild('TypeName') ?? n.getChild('GenericType')?.firstChild
        if (!type || text(type) === 'var')
          type = entry.getChild('ObjectCreationExpression')?.getChild('TypeName')
        if (field) b.define(name, 'property', owner)
        b.type(field ? owner + '.' + text(name) : text(name), type ? [text(type)] : [], scope)
      }
    }
    if (n.name === 'MethodInvocation') {
      const method = n.getChild('MethodName')
      if (!method) return
      const qualified = method.from !== n.from
      const receiver = qualified ? expression(n.firstChild) : []
      if (!qualified || receiver.length) b.use(method, [...receiver, text(method)], ownerOf(n), true)
    }
    if (n.name === 'TypeName' || (n.name === 'Identifier' && n.parent?.name !== 'MethodName')) {
      if (n.parent?.name === 'FieldAccess' && n.to === n.parent.to) b.use(n, expression(n.parent), ownerOf(n))
      else if (n.name === 'TypeName' || /^\p{Lu}/u.test(text(n))) b.use(n, [text(n)], ownerOf(n))
    }
    if (n.name === 'EnumConstant')
      b.define(n.getChild('Definition') ?? children(n)[0] ?? null, 'classConstant', ownerOf(n))
  })
}
