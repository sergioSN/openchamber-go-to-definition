import { parser } from '@replit/codemirror-lang-csharp'
import { Indexer, ref, walk, type Node } from './indexer.ts'

// This grammar flattens a number of C# declarations into their enclosing
// brace groups. Work on its leaf tokens, excluding comments and all literals.
export function csharp(b: Indexer) {
  const { text } = b
  const nodes: Node[] = []
  walk(parser.parse(b.source).topNode, (n) => {
    if (n.name.includes('Comment') || n.name.includes('Literal') || n.type.isError) return false
    if (!n.firstChild && n.from < n.to) nodes.push(n)
  })
  const at = (i: number) => text(nodes[i])
  const isId = (i: number) =>
    ['Ident', 'TypeIdentifier', 'MethodName', 'VarName', 'ParamName', 'PropertyName', 'SimpleType'].includes(
      nodes[i]?.name ?? '',
    )
  const classes = ['class', 'interface', 'struct', 'record', 'enum']
  const pairs = new Map<number, number>()
  const openings: number[] = []
  for (let i = 0; i < nodes.length; i++) {
    if (['{', '('].includes(at(i))) openings.push(i)
    if (['}', ')'].includes(at(i)) && openings.length) {
      const start = openings.pop()!
      pairs.set(start, i)
      pairs.set(i, start)
    }
  }
  const owners: { name: string; end: number }[] = []
  let methodEnd = -1
  for (let i = 0; i < nodes.length; i++) {
    while (owners.length && owners.at(-1)!.end < i) owners.pop()
    const n = nodes[i]!,
      word = text(n),
      owner = owners.at(-1)?.name
    if (word === 'namespace' || (word === 'using' && at(i + 1) !== '(')) {
      let start = i + 1
      const isStatic = at(start) === 'static'
      if (isStatic) start++
      const alias = at(start + 1) === '=' ? nodes[start] : null
      if (alias) start += 2
      let end = start
      while (at(end + 1) === '.' && isId(end + 2)) end += 2
      if (!isId(start) || ![';', '{'].includes(at(end + 1))) continue
      const namespace = nodes
        .slice(start, end + 1)
        .map(text)
        .join('')
      if (word === 'namespace') b.info.namespace = namespace
      else if (alias) b.bind(alias, ref(at(end), namespace))
      else if (isStatic) b.info.statics.push(namespace)
      else b.info.stars.push(namespace)
      i = end
      continue
    }
    if (classes.includes(word) && isId(i + 1)) {
      const name = nodes[++i]!
      b.define(name, 'class')
      let brace = i + 1
      while (brace < nodes.length && !['{', ';'].includes(at(brace))) brace++
      if (at(brace) === '{') owners.push({ name: text(name), end: pairs.get(brace) ?? nodes.length })
      continue
    }
    if (n.name === 'VarName' || n.name === 'ParamName') {
      const type = at(i - 1) === 'var' && at(i + 2) === 'new' ? at(i + 3) : isId(i - 1) ? at(i - 1) : ''
      const field = owner && i > methodEnd && n.name !== 'ParamName'
      const scope = field ? undefined : { from: n.from, to: nodes[methodEnd]?.to ?? b.source.length }
      if (field) b.define(n, 'property', owner)
      b.type(field ? owner + '.' + word : word, type ? [type] : [], scope)
      continue
    }
    if (!isId(i)) continue
    let open = i + 1
    if (at(open) === '<') {
      let level = 1
      for (open++; open < nodes.length && open - i < 50; open++) {
        if (at(open) === '<') level++
        if (at(open) === '>' && !--level) {
          open++
          break
        }
      }
    }
    if (at(open) === '(') {
      const close = pairs.get(open)
      const next = close && at(close + 1)
      const declaration =
        close && owner && isId(i - 1) && (next === '{' || next === '=>' || next === ';') && at(i - 2) !== '.'
      if (declaration || (close && word === owner && next === '{')) {
        if (word !== owner) b.define(n, 'method', owner)
        methodEnd = pairs.get(close + 1) ?? close + 1
        if (next === '=>') while (methodEnd < nodes.length && at(methodEnd) !== ';') methodEnd++
        continue
      }
      const names = [word]
      for (let j = i - 1; j > 0 && at(j) === '.' && names.length < 12; j -= 2) {
        if (at(j - 1) === ')') {
          const ctor = pairs.get(j - 1)
          if (ctor && at(ctor - 2) === 'new') names.unshift(at(ctor - 1))
          break
        }
        names.unshift(at(j - 1))
      }
      b.use(n, names, owner, true)
    } else if (n.name === 'TypeIdentifier' || (at(i + 1) === '.' && /^\p{Lu}/u.test(word)))
      b.use(n, [word], owner)
  }
}
