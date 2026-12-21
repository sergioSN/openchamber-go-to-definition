import type { Span } from './symbols.ts'

// php-parser's output is heterogeneous (e.g. "name" may be a string,
// identifier, expression or null). Read only the fields used for navigation.
export type Ast = { kind: string; [key: string]: unknown }

export function node(value: unknown): Ast | undefined {
  if (value && typeof value === 'object' && 'kind' in value && typeof value.kind === 'string') {
    return value as Ast
  }
}

export function nodes(value: unknown): Ast[] {
  return (Array.isArray(value) ? value : [value]).flatMap((v) => node(v) ?? [])
}

export function nameOf(value: unknown): string {
  if (typeof value === 'string') return value
  const name = node(value)?.name
  if (typeof name === 'string') return name
  const id = node(name)
  return id?.kind === 'identifier' && typeof id.name === 'string' ? id.name : ''
}

export function span(value: unknown): Span | undefined {
  const pos = node(value)?.loc as { start: { offset: number }; end: { offset: number } } | undefined
  if (pos && pos.end.offset > pos.start.offset) return { from: pos.start.offset, to: pos.end.offset }
}

export function children(parent: Ast): Ast[] {
  const result: Ast[] = []
  for (const [key, value] of Object.entries(parent)) {
    if (key === 'loc' || key === 'errors' || key === 'comments' || key.endsWith('Comments')) continue
    for (const child of nodes(value)) result.push(child)
  }
  return result
}

export function docComment(n: Ast) {
  return nodes(n.leadingComments)
    .map((c) => String(c.value ?? ''))
    .join('\n')
}
