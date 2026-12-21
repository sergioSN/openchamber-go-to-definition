import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, symlink, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { serverDefinitions, type DefinitionHost } from '../src/lsp/client.ts'
import { documentFor, locationsFor } from '../src/lsp/paths.ts'
import { positionAt, offsetAt, isPoint, type Location } from '../src/lsp/protocol.ts'
import { childEnvironment, programFor } from '../src/lsp/server.ts'
import type { Source } from '../src/symbols.ts'

const zero = { line: 0, character: 0 }
test('LSP positions round-trip emoji, non-ASCII identifiers and empty lines', () => {
  const text = '// 🛒\n\ncafé = 🎻 + 2\n'
  for (let i = 0; i <= text.length; i++) assert.equal(offsetAt(text, positionAt(text, i)), i)
  assert.equal(offsetAt(text, { line: 0, character: 10 }), undefined)
  assert.equal(offsetAt(text, { line: 4, character: 0 }), undefined)
  for (const p of [null, {}, '1', { line: -1, character: 0 }, { line: 0, character: 1.5 }])
    assert.equal(isPoint(p), false)
})

test('child processes receive neither service credentials nor project executables on PATH', () => {
  const root = join(tmpdir(), 'example')
  const good = join(tmpdir(), 'tools')
  const env = childEnvironment(root, {
    PATH: [good, '.', '', root, join(root, 'node_modules', '.bin')].join(delimiter),
    HOME: '/home/example',
    OPENCHAMBER_SERVICE_TOKEN: 'dummy',
    NODE_OPTIONS: 'test',
  })
  assert.deepEqual(env, { PATH: good, HOME: '/home/example' })
})

test('only an executable outside the project can be selected as a language server', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'lookup-test-'))
  t.after(() => rm(temp, { force: true, recursive: true }))
  const home = await realpath(temp),
    root = join(home, 'shop'),
    bin = join(home, 'bin'),
    safe = join(home, 'safe')
  const file = process.platform === 'win32' ? 'gopls.exe' : 'gopls'
  for (const dir of [root, bin, safe]) await mkdir(dir)
  await writeFile(join(root, file), '', { mode: 0o700 })
  await symlink(join(root, file), join(bin, file))
  const linked = join(home, 'alias')
  await symlink(root, linked, 'dir')
  const env = { PATH: [root, linked, bin, safe].join(delimiter) }
  assert.equal(programFor(root, 'go', env), undefined)
  await writeFile(join(safe, file), '', { mode: 0o700 })
  const command = programFor(root, 'go', env)
  assert.equal(command?.executable, join(safe, file))
  assert.equal(command?.env.PATH, [bin, safe].join(delimiter))
})
test('check real paths on input and on Location or LocationLink output', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'definition-test-'))
  t.after(() => rm(home, { force: true, recursive: true }))
  const root = join(await realpath(home), 'workspace')
  await mkdir(root)
  const here = join(root, 'a b.ts')
  const outside = join(home, 'private.ts')
  const indirect = join(root, 'indirect.ts')
  await writeFile(here, 'const cost=12')
  await writeFile(outside, 'const hidden=1')
  await symlink(outside, indirect)
  const input = { root, path: 'a b.ts', content: 'const cost=12', position: zero }
  assert.equal((await documentFor(input))?.uri, pathToFileURL(here).href)
  await writeFile(join(root, 'other.js'), '')
  await writeFile(join(root, 'other.py'), '')
  const withOriginal = (path: string) => documentFor({ ...input, original: { path, content: 'unsaved' } })
  assert.equal((await withOriginal('other.js'))?.original?.text, 'unsaved')
  for (const name of ['a b.ts', 'other.py', 'missing.ts', '../private.ts', 'indirect.ts']) {
    assert.equal(await withOriginal(name), undefined, name)
  }
  for (const path of [
    '../private.ts',
    'indirect.ts',
    'bad.txt',
    'a//b.ts',
    outside,
    '.git/config.ts',
    'file:///etc/secret.ts',
  ]) {
    assert.equal(await documentFor({ ...input, path }), undefined, path)
  }
  const range = { start: zero, end: { line: 0, character: 3 } }
  const uri = pathToFileURL(here).href
  const allowed = [{ path: 'a b.ts', ...range }]
  assert.deepEqual(await locationsFor({ uri, range }, root), allowed)
  assert.deepEqual(
    await locationsFor(
      [
        { targetUri: uri, targetSelectionRange: range, targetRange: { start: zero, end: zero } },
        { uri, range },
        { uri: pathToFileURL(outside).href, range },
        { uri: pathToFileURL(indirect).href, range },
        { uri: 'https://example.org/a.ts', range },
        { uri: 'file://hostname/a.ts', range },
        { uri, range: { start: { line: -2, character: 0 }, end: zero } },
      ],
      root,
    ),
    allowed,
  )
})

function fixture(locations: Location[], text = 'from pricing import total\ntotal()') {
  const current: Source = { path: 'cart.py', content: text, index: { links: [], definitions: [] } }
  const original: Source = {
    path: 'pricing.py',
    content: 'def total():\n return 1',
    index: { links: [], definitions: [] },
  }
  const host: DefinitionHost = {
    serviceRequest: async () => ({ status: 200, body: JSON.stringify({ status: 'ok', locations }) }),
  }
  return {
    root: '/shop',
    current,
    original,
    host,
    position: 0,
    bytes: true,
    signal: new AbortController().signal,
    read: async () => assert.fail('disk read'),
    analyze: async () => assert.fail('parse'),
  }
}
test('use the unsaved original for LSP jumps and ignore invalid, unrelated or stale results', async () => {
  const start = { line: 0, character: 4 },
    end = { line: 0, character: 9 }
  const ctx = fixture([
    { path: 'pricing.py', start, end },
    { path: '../private.py', start, end },
    { path: 'pricing.py', start, end: { line: 5, character: 0 } },
    { path: 'cart.py', start: zero, end },
  ])
  const result = await serverDefinitions(ctx)
  assert.equal(result.matches.length, 1)
  assert.equal(result.matches[0]?.file, ctx.original)
  assert.equal(result.matches[0]?.definition.name, 'total')
})

test('only documents handled by the same server travel together', async () => {
  const ctx = fixture([])
  const requests: { original?: { path: string; content: string } }[] = []
  ctx.host = {
    serviceRequest: async ({ body }) => {
      requests.push(JSON.parse(body!))
      return { status: 200, body: '{"status":"ok","locations":[]}' }
    },
  }
  await serverDefinitions(ctx)
  await serverDefinitions({ ...ctx, original: ctx.current })
  await serverDefinitions({ ...ctx, original: { ...ctx.original, path: 'cart.vue' } })
  assert.deepEqual(
    requests.map((r) => r.original),
    [{ path: ctx.original.path, content: ctx.original.content }, undefined, undefined],
  )
})
test('large documents use binary transfer only on hosts that support it', async () => {
  const ctx = fixture([], 'x'.repeat(70000))
  await assert.rejects(serverDefinitions({ ...ctx, bytes: false }))
  let sent = 0
  ctx.host = {
    serviceRequest: async ({ bytes }: { bytes?: Uint8Array }) => {
      sent = bytes?.length ?? 0
      return { status: 200, body: '{"status":"ok","locations":[]}' }
    },
  }
  await serverDefinitions(ctx)
  assert.ok(sent > 70000)
})
test('cancelled LSP calls never contact the service', async () => {
  const ctx = fixture([])
  ctx.host = { serviceRequest: async () => assert.fail('unexpected request') }
  await assert.rejects(serverDefinitions({ ...ctx, signal: AbortSignal.abort() }), { name: 'AbortError' })
})
