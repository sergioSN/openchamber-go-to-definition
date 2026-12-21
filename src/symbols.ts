export type GlobalKind = 'class' | 'function' | 'constant'
export type MemberKind = 'method' | 'property' | 'classConstant'

/** A receiver can itself be the result of a property access or a call. */
export type Target =
  | { kind: GlobalKind; name: string; fallback?: string }
  | { kind: MemberKind; name: string; receivers: Target[] }

export type Span = { from: number; to: number }
export type Link = Span & { target: Target }
export type Definition = Span & {
  kind: GlobalKind | MemberKind
  name: string
  owner?: string
  parents?: string[]
  traits?: string[]
  types?: string[]
}
export type Index = { definitions: Definition[]; links: Link[] }
export type Source = { path: string; content: string; index: Index }
export type Destination = { file: Source; definition: Definition }
export type Analyze = (content: string) => Promise<Index>
export type ReadFile = (path: string, signal?: AbortSignal) => Promise<string | null>
export type ListFiles = (path: string, signal?: AbortSignal) => Promise<string[]>

// PHP compares classes, functions and methods case-insensitively, but
// properties, constants and enum cases are case-sensitive.
export const keyFor = (kind: Definition['kind'], name: string) =>
  kind === 'class' || kind === 'function' || kind === 'method' ? name.toLowerCase() : name

export function linkAt(links: Link[], position: number): Link | undefined {
  let left = 0,
    right = links.length
  while (left < right) {
    const mid = (left + right) >>> 1
    if (links[mid]!.from <= position) left = mid + 1
    else right = mid
  }
  const link = links[left - 1]
  return link && position <= link.to ? link : undefined
}

export const normalizeLines = (content: string) => content.replace(/\r\n?/g, '\n')
