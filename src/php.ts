import { Engine } from 'php-parser'
import { children, docComment, nameOf, node, nodes, span, type Ast } from './php-ast.ts'
import { classTarget, docTypes, Names, typeName, typeList, type Scope } from './names.ts'
import type { Definition, Index, Link, Target } from './symbols.ts'

const parser = new Engine({
  parser: { version: '8.5', extractDoc: true, suppressErrors: true },
  ast: { withPositions: true },
})

const classes = new Set(['class', 'enum', 'interface', 'trait'])
const functions = new Set(['function', 'method', 'closure', 'arrowfunc'])
const lookups = new Set(['staticlookup', 'propertylookup', 'nullsafepropertylookup'])
const special = new Set(['selfreference', 'staticreference', 'parentreference'])
const maxDepth = 12

function asClass(value: unknown, scope: Scope): Target[] {
  const name = typeName(value, scope)
  return name ? [classTarget(name)] : []
}

function callable(what: Ast, scope: Scope, depth: number): Target | undefined {
  if (what.kind === 'name') {
    return scope.names.resolve('function', nameOf(what), what.resolution === 'rn')
  }
  if (lookups.has(what.kind)) return member(what, scope, true, depth)
}

function member(lookup: Ast, scope: Scope, method: boolean, depth: number): Target | undefined {
  const offset = node(lookup.offset)
  // Class::$service is a literal property, but Class::$service() is a
  // variable method name. An instance's $obj->$service is also dynamic.
  const staticProperty =
    !method &&
    lookup.kind === 'staticlookup' &&
    offset?.kind === 'variable' &&
    typeof offset.name === 'string'
  // $x->$method() and Class::{$name}() are dynamic and cannot be inferred.
  if (offset?.kind !== 'identifier' && !staticProperty) return
  const name = nameOf(offset)
  const receiver = node(lookup.what)
  const receivers =
    lookup.kind === 'staticlookup' && receiver?.kind === 'name'
      ? asClass(receiver, scope)
      : infer(receiver, scope, depth + 1)
  if (!name || !receivers.length) return
  if (method) return { kind: 'method', name, receivers }
  if (lookup.kind !== 'staticlookup' || staticProperty) return { kind: 'property', name, receivers }
  if (name.toLowerCase() !== 'class') return { kind: 'classConstant', name, receivers }
}

function infer(expr: Ast | undefined, scope: Scope, depth = 0): Target[] {
  if (!expr || depth > maxDepth) return []
  if (expr.kind === 'variable') {
    return expr.name === 'this' && scope.owner
      ? [classTarget(scope.owner)]
      : (scope.variables.get(nameOf(expr)) ?? [])
  }
  if (expr.kind === 'new') {
    const what = node(expr.what)
    return what && (what.kind === 'name' || special.has(what.kind)) ? asClass(what, scope) : []
  }
  if (special.has(expr.kind)) return asClass(expr, scope)
  // A conditional can return more than one type. Preserve the alternatives
  // for the definition picker, with a bound on nested, repeated choices.
  if (expr.kind === 'retif' || (expr.kind === 'bin' && expr.type === '??') || expr.kind === 'match') {
    const arms =
      expr.kind === 'match'
        ? nodes(expr.arms).map((arm) => arm.body)
        : expr.kind === 'retif'
          ? [expr.trueExpr ?? expr.test, expr.falseExpr]
          : [expr.left, expr.right]
    const options = new Set<Target>()
    for (const arm of arms) {
      for (const option of infer(node(arm), scope, depth + 1)) {
        options.add(option)
        if (options.size >= maxDepth) return [...options]
      }
    }
    return [...options]
  }
  if (expr.kind === 'call') {
    const what = node(expr.what)
    const target = what && callable(what, scope, depth)
    return target ? [target] : []
  }
  if (lookups.has(expr.kind)) {
    const target = member(expr, scope, false, depth)
    return target ? [target] : []
  }
  return []
}

function parameterTypes(fn: Ast, scope: Scope): Map<string, Target[]> {
  const result = new Map<string, Target[]>()
  const doc = docComment(fn)
  for (const match of doc.matchAll(/@param\s+(\S+)\s+\$(\w+)/g)) {
    result.set(match[2]!, docTypes(match[1], scope).map(classTarget))
  }
  for (const arg of nodes(fn.arguments)) {
    if (arg.type) result.set(nameOf(arg), typeList(arg.type, scope).map(classTarget))
  }
  return result
}

// Older projects often inject a typed argument into an untyped property.
function constructorTypes(body: Ast[], scope: Scope): Map<string, string[]> {
  const result = new Map<string, string[]>()
  const ctor = body.find((n) => n.kind === 'method' && nameOf(n).toLowerCase() === '__construct')
  if (!ctor) return result
  const variables = parameterTypes(ctor, scope)
  for (const statement of nodes(node(ctor.body)?.children)) {
    const expr = node(statement.expression)
    if (expr?.kind !== 'assign' || expr.operator !== '=') continue
    const left = node(expr.left)
    const receiver = node(left?.what)
    if (left?.kind !== 'propertylookup' || receiver?.kind !== 'variable' || receiver.name !== 'this') continue
    const types = infer(node(expr.right), { ...scope, variables })
      .filter((t) => t.kind === 'class')
      .map((t) => t.name)
    if (types.length) result.set(nameOf(left.offset), types)
  }
  return result
}

export function analyzePhp(source: string): Index {
  const definitions: Definition[] = []
  const links: Link[] = []
  const addDefinition = (n: Ast, def: Omit<Definition, 'from' | 'to'>) => {
    const range = span(n.name)
    if (!range || !def.name) return
    // The parser includes "case " in some enum case names and "$" in properties.
    const short = nameOf(n)
    const from = range.to - short.length
    if (from >= range.from && source.slice(from, range.to) === short) range.from = from
    definitions.push({ ...range, ...def })
  }
  const link = (at: unknown, target?: Target) => {
    const range = span(at)
    if (range && target?.name) links.push({ ...range, target })
  }

  function visitClass(n: Ast, outer: Scope) {
    if (!nameOf(n) || n.isAnonymous) return
    const owner = outer.names.qualify(nameOf(n))
    const body = nodes(n.body)
    const parents = nodes(n.extends).flatMap((t) => typeList(t, outer))
    const traits = body
      .filter((m) => m.kind === 'traituse')
      .flatMap((m) => nodes(m.traits))
      .flatMap((t) => typeList(t, outer))
    addDefinition(n, { kind: 'class', name: owner, parents, traits })
    const scope = { ...outer, owner, parent: parents[0], variables: new Map<string, Target[]>() }
    const assigned = constructorTypes(body, scope)
    for (const part of body) {
      if (part.kind === 'propertystatement') {
        for (const prop of nodes(part.properties)) {
          const name = nameOf(prop)
          const types = prop.type
            ? typeList(prop.type, scope)
            : (assigned.get(name) ?? docTypes(/@var\s+(\S+)/.exec(docComment(part))?.[1], scope))
          addDefinition(prop, { kind: 'property', name, owner, types })
        }
      } else if (part.kind === 'method' && nameOf(part).toLowerCase() === '__construct') {
        for (const arg of nodes(part.arguments)) {
          if (arg.flags)
            addDefinition(arg, {
              kind: 'property',
              name: nameOf(arg),
              owner,
              types: typeList(arg.type, scope),
            })
        }
      } else if (part.kind === 'enumcase') {
        addDefinition(part, { kind: 'classConstant', name: nameOf(part), owner, types: [owner] })
      }
    }
    for (const child of children(n)) visit(child, scope, n)
  }

  function visitFunction(n: Ast, outer: Scope) {
    const method = n.kind === 'method'
    const scope = { ...outer, variables: parameterTypes(n, outer) }
    if (n.kind === 'arrowfunc' || n.kind === 'closure') {
      const captures = nodes(n.uses).map(nameOf)
      for (const [name, types] of outer.variables) {
        if ((n.kind === 'arrowfunc' || captures.includes(name)) && !scope.variables.has(name)) {
          scope.variables.set(name, types)
        }
      }
    } else {
      const types = n.type
        ? typeList(n.type, scope)
        : docTypes(/@return\s+(\S+)/.exec(docComment(n))?.[1], scope)
      if (nameOf(n))
        addDefinition(n, {
          kind: method ? 'method' : 'function',
          name: method ? nameOf(n) : scope.names.qualify(nameOf(n)),
          owner: method ? scope.owner : undefined,
          types,
        })
    }
    for (const child of children(n)) visit(child, scope, n)
  }

  function visit(n: Ast, scope: Scope, parent?: Ast) {
    if (n.kind === 'usegroup' || n.kind === 'commentblock' || n.kind === 'commentline') return
    if (n.kind === 'namespace' || n.kind === 'program') {
      const names = new Names(nameOf(n))
      const inner: Scope = { names, variables: new Map() }
      const statements = nodes(n.children)
      for (const s of statements) if (s.kind === 'usegroup') names.addImports(s, source, links)
      for (const s of statements) visit(s, inner, n)
      return
    }
    if (classes.has(n.kind)) return visitClass(n, scope)
    if (functions.has(n.kind)) return visitFunction(n, scope)

    if (n.kind === 'catch') {
      const local = { ...scope, variables: new Map(scope.variables) }
      const variable = nameOf(n.variable)
      if (variable)
        local.variables.set(
          variable,
          nodes(n.what).flatMap((t) => asClass(t, scope)),
        )
      for (const child of children(n)) visit(child, local, n)
      return
    }

    const hint = /@var\s+(\S+)\s+\$(\w+)/.exec(docComment(n))
    if (hint) scope.variables.set(hint[2]!, docTypes(hint[1], scope).map(classTarget))
    if (n.kind === 'assign' && node(n.left)?.kind === 'variable') {
      const name = nameOf(n.left)
      const inferred = n.operator === '=' ? infer(node(n.right), scope) : []
      // Evaluate the right-hand side in the previous environment.
      for (const child of children(n)) visit(child, scope, n)
      const annotation = /@var\s+(\S+)\s+\$(\w+)/.exec(parent ? docComment(parent) : '')
      scope.variables.set(
        name,
        annotation?.[2] === name ? docTypes(annotation[1], scope).map(classTarget) : inferred,
      )
      return
    }

    if (n.kind === 'constant') {
      if (parent?.kind === 'classconstant') {
        addDefinition(n, { kind: 'classConstant', owner: scope.owner, name: nameOf(n) })
      } else addDefinition(n, { kind: 'constant', name: scope.names.qualify(nameOf(n)) })
    } else if (n.kind === 'name' || special.has(n.kind)) {
      if (parent?.kind === 'call' && parent.what === n) {
        link(n, callable(n, scope, 0))
      } else if (
        special.has(n.kind) ||
        parent?.type === n ||
        parent?.extends === n ||
        parent?.what === n ||
        ['uniontype', 'intersectiontype', 'class', 'traituse', 'interface', 'enum', 'catch'].includes(
          parent?.kind ?? '',
        ) ||
        (parent?.kind === 'bin' && parent.type === 'instanceof' && parent.right === n)
      ) {
        link(n, asClass(n, scope)[0])
      } else {
        const name = nameOf(n)
        if (
          scope.names.aliases.constant.has(name) ||
          /^[A-Z_][A-Z_0-9]*$/.test(name) ||
          name.includes('\\')
        ) {
          link(n, scope.names.resolve('constant', name, n.resolution === 'rn'))
        }
      }
    } else if (n.kind === 'attribute') {
      const range = span(n)
      const name = nameOf(n)
      if (range && name)
        links.push({
          from: range.from,
          to: range.from + name.length,
          target: scope.names.resolve('class', name),
        })
    } else if (lookups.has(n.kind)) {
      link(n.offset, member(n, scope, parent?.kind === 'call' && parent.what === n, 0))
    }
    for (const child of children(n)) visit(child, scope, n)
  }

  const root = node(parser.parseCode(source, 'document.php'))
  if (root) visit(root, { names: new Names(''), variables: new Map() })
  links.sort((a, b) => a.from - b.from)
  return { definitions, links }
}
