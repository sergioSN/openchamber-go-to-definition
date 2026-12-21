import type { Language } from '../languages.ts'

// Fixed, non-configurable commands. Neither an import nor a workspace setting
// may choose a program, a shell command, or the arguments the service runs.
const typescript = ['typescript-language-server', '--stdio'] as const
export const commands = {
  php: ['intelephense', '--stdio'],
  javascript: typescript,
  javascriptreact: typescript,
  typescript: typescript,
  typescriptreact: typescript,
  vue: ['vue-language-server', '--stdio'],
  python: ['pyright-langserver', '--stdio'],
  java: ['jdtls'],
  csharp: ['csharp-ls'],
  rust: ['rust-analyzer'],
  go: ['gopls'],
} as const satisfies Record<Language, readonly [string, ...string[]]>

export type Point = { line: number; character: number }
export type Location = { path: string; start: Point; end: Point }
type BufferSnapshot = { path: string; content: string }
export type Request = BufferSnapshot & { root: string; position: Point; original?: BufferSnapshot }
export type Response = {
  status: 'ok' | 'unavailable' | 'timeout' | 'invalid' | 'busy'
  locations: Location[]
}

export function isPoint(value: unknown): value is Point {
  if (!value || typeof value !== 'object') return false
  const p = value as Point
  return [p.line, p.character].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 2_000_000)
}

// Both LSP's default encoding and CodeMirror offsets count UTF-16 code units.
export function positionAt(content: string, offset: number): Point {
  const before = content.slice(0, offset)
  return { line: before.split('\n').length - 1, character: before.length - before.lastIndexOf('\n') - 1 }
}
export function offsetAt(content: string, point: Point) {
  if (!isPoint(point)) return
  let start = 0
  for (let i = 0; i < point.line; i++) {
    const end = content.indexOf('\n', start)
    if (end < 0) return
    start = end + 1
  }
  const end = content.indexOf('\n', start)
  if (start + point.character > (end === -1 ? content.length : end)) return
  return start + point.character
}
