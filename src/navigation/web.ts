import { parser } from '@lezer/javascript'
import { vueLanguage } from '@codemirror/lang-vue'
import { ancestor, children, Indexer, ref, walk, type Node } from './indexer.ts'

const js = parser.configure({ dialect: 'jsx' })
const ts = parser.configure({ dialect: 'ts' })
const tsx = parser.configure({ dialect: 'ts jsx' })
const classKinds = [
  'ClassDeclaration',
  'ClassExpression',
  'InterfaceDeclaration',
  'EnumDeclaration',
  'TypeAliasDeclaration',
]
const functions = [
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunction',
  'MethodDeclaration',
  'Property',
]
const id = (n: Node) => n.getChild('VariableDefinition') ?? n.getChild('TypeDefinition')
function scopeOf(node: Node) {
  const outer = ancestor(node, ...functions, 'Block')
  return outer ?? undefined
}

export function web(b: Indexer) {
  const { text, language } = b
  const p =
    language === 'vue'
      ? vueLanguage.parser
      : language === 'typescript'
        ? ts
        : language === 'typescriptreact'
          ? tsx
          : js
  const root = p.parse(b.source).topNode
  const nameOf = (n: Node | null) =>
    n && id(n) ? text(id(n)) : n?.parent?.getChild('default') ? 'default' : undefined
  const ownerOf = (n: Node) => nameOf(ancestor(n, ...classKinds))
  const exported = (node: Node, name: string) => {
    const parent = node.parent?.name === 'AmbientDeclaration' ? node.parent.parent : node.parent
    if (parent?.name !== 'ExportDeclaration') return
    b.info.exports.set(parent.getChild('default') ? 'default' : name, ref(name))
  }
  function expression(n: Node | null, depth = 0): string[] {
    if (!n || depth > 12) return []
    if (['VariableName', 'TypeName', 'this', 'super', 'PropertyName', 'JSXIdentifier'].includes(n.name))
      return [text(n)]
    if (n.name === 'MemberExpression' || n.name === 'JSXMemberExpression') {
      const lhs = expression(n.firstChild, depth + 1)
      if (!lhs.length || !['PropertyName', 'JSXIdentifier'].includes(n.lastChild?.name ?? '')) return []
      return [...lhs, text(n.lastChild)]
    }
    if (n.name === 'NewExpression' || n.name === 'ParenthesizedExpression' || n.name === 'TypeAnnotation')
      return expression(n.firstChild?.nextSibling ?? null, depth + 1)
    if (n.name === 'CallExpression' && /^[A-Z]/.test(text(n.firstChild)))
      return expression(n.firstChild, depth + 1)
    return []
  }
  function imports(n: Node) {
    const from = b.literal(n.getChild('String'))
    if (!from) return
    const base = n.getChild('VariableDefinition')
    if (base) b.bind(base, ref(n.getChild('Star') ? '*' : 'default', from))
    for (const entry of n.getChild('ImportGroup')?.getChildren('VariableDefinition') ?? []) {
      const remote = entry.prevSibling?.name === 'as' ? entry.prevSibling.prevSibling : entry
      const target = ref(text(remote), from)
      b.bind(entry, target)
      b.link(remote, target)
    }
  }
  function exports(n: Node) {
    const from = b.literal(n.getChild('String')) || undefined
    const group = n.getChild('ExportGroup')
    if (group)
      for (const item of group.getChildren('VariableName')) {
        if (item.prevSibling?.name === 'as') continue
        const as = item.nextSibling?.name === 'as' ? item.nextSibling.nextSibling : item
        const value = ref(text(item), from)
        b.info.exports.set(text(as), value)
        b.link(item, value)
        b.link(as, value)
      }
    if (from && n.getChild('Star')) {
      const as = n.getChild('VariableName')
      if (as) b.info.exports.set(text(as), ref('*', from))
      else b.info.stars.push(from)
    }
    const def = n.getChild('default')
    if (!def) return
    const value = def.nextSibling
    if (value?.name === 'VariableName') b.info.exports.set('default', ref(text(value)))
    else if (!value || !id(value)) {
      b.define(def, 'constant', undefined, 'default')
      b.info.exports.set('default', ref('default'))
    }
  }

  function variable(n: Node) {
    const call = n.getChild('CallExpression')
    if (call && text(call.firstChild) === 'require') {
      const from = b.literal(call.getChild('ArgList')?.getChild('String'))
      if (from) {
        b.bind(id(n), ref('*', from))
        for (const entry of n.getChild('ObjectPattern')?.getChildren('PatternProperty') ?? []) {
          const name = id(entry)
          const target = ref(text(entry.getChild('PropertyName') ?? name), from)
          b.bind(name, target)
          b.link(entry.getChild('PropertyName'), target)
        }
        return
      }
    }
    for (const name of n.getChildren('VariableDefinition')) {
      const type = name.nextSibling?.name === 'TypeAnnotation' ? name.nextSibling : null
      const eq = (type ?? name).nextSibling
      const value = eq?.name === 'Equals' ? eq.nextSibling : null
      const scope = scopeOf(n)
      b.define(
        name,
        value?.name === 'ArrowFunction' || value?.name === 'FunctionExpression' ? 'function' : 'constant',
        undefined,
        text(name),
        scope,
      )
      exported(n, text(name))
      const names = expression(type ?? value)
      // A function or object name is itself the receiver of its members.
      if (names.length || (scope && !value?.name.includes('Function'))) b.type(text(name), names, scope)
    }
  }
  function property(n: Node) {
    const name = n.getChild('PropertyDefinition')
    if (!name) return
    const obj = n.parent?.parent
    if (obj?.name === 'AssignmentExpression' && text(obj.firstChild) === 'module.exports') {
      const value = n.lastChild
      if (value?.name === 'VariableName' || value === name || value?.name === 'PropertyDefinition')
        b.info.exports.set(text(name), ref(text(value)))
      else {
        b.define(name, 'function')
        b.info.exports.set(text(name), ref(text(name)))
      }
      return
    }
    const owner =
      obj?.name === 'VariableDeclaration'
        ? text(id(obj))
        : obj?.name === 'ExportDeclaration'
          ? 'default'
          : undefined
    if (owner) b.define(name, 'method', owner)
  }
  function commonJs(n: Node) {
    const left = n.firstChild
    if (!left) return
    const parts = expression(left)
    if (parts[0] === 'module') parts.shift()
    if (parts[0] !== 'exports' || parts.length > 2) return
    const name = parts[1] ?? 'default'
    const value = n.lastChild
    if (value?.name === 'VariableName') b.info.exports.set(name, ref(text(value)))
    else {
      b.define(left.lastChild ?? left, 'function', undefined, name)
      b.info.exports.set(name, ref(name))
    }
  }

  walk(root, (n) => {
    const parent = n.parent
    if (n.name === 'ImportDeclaration') {
      imports(n)
      return false
    }
    if (n.name === 'ExportDeclaration') exports(n)
    if (n.name === 'ExportGroup') return false
    if (n.name === 'VariableDeclaration') variable(n)
    if (n.name === 'AssignmentExpression') commonJs(n)
    if (n.name === 'Property') property(n)
    const functionDeclaration = n.name === 'FunctionDeclaration' || n.name === 'AmbientFunctionDeclaration'
    if (classKinds.includes(n.name) || functionDeclaration) {
      const name = id(n)
      if (name) {
        b.define(name, functionDeclaration ? 'function' : 'class', undefined, text(name), scopeOf(n))
        exported(n, text(name))
      }
    }
    if (n.name === 'MethodDeclaration' || n.name === 'PropertyDeclaration' || n.name === 'MethodType') {
      const name = n.getChild('PropertyDefinition'),
        owner = ownerOf(n)
      if (owner && name) {
        b.define(name, n.name === 'PropertyDeclaration' ? 'property' : 'method', owner)
        const type = expression(n.getChild('TypeAnnotation') ?? n.getChild('NewExpression'))
        if (type.length) b.type(owner + '.' + text(name), type)
      }
    }
    if (n.name === 'ParamList' && parent) {
      for (const name of n.getChildren('VariableDefinition')) {
        const type = expression(name.nextSibling?.name === 'TypeAnnotation' ? name.nextSibling : null)
        b.type(text(name), type, parent)
        if (text(parent.getChild('PropertyDefinition')) === 'constructor' && type.length) {
          const owner = ownerOf(parent)
          if (owner) b.type(owner + '.' + text(name), type)
        }
      }
    }
    if (n.name === 'VariableName' || n.name === 'TypeName') {
      b.use(n, [text(n)], ownerOf(n), parent?.name === 'CallExpression')
    } else if (n.name === 'PropertyName' && parent?.name === 'MemberExpression') {
      b.use(n, expression(parent), ownerOf(n), parent.parent?.name === 'CallExpression')
    } else if (n.name === 'JSXIdentifier' && parent?.name !== 'JSXAttribute') {
      const path =
        parent?.name === 'JSXMemberExpression' && n.from !== parent.from ? expression(parent) : [text(n)]
      b.use(n, path)
    } else if (n.name === 'TagName' && language === 'vue') {
      const tag = text(n)
      b.use(n, [tag.includes('-') ? tag.replace(/(^|-)(\w)/g, (_, _prefix, c) => c.toUpperCase()) : tag])
    }
  })
  if (language === 'vue' && !b.info.exports.has('default')) {
    const top = children(root).find((n) => n.name === 'Element')
    const tag = top?.firstChild?.getChild('TagName')
    if (tag) {
      b.define(tag, 'constant', undefined, 'default')
      b.info.exports.set('default', ref('default'))
    }
  }
}
