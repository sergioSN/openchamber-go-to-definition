import assert from 'node:assert/strict'
import test from 'node:test'
import { HostRequestError } from '@openchamber/sdk'
import { projectReader } from '../src/files.ts'
import { Composer } from '../src/composer.ts'
import { resolveDefinition } from '../src/resolve.ts'
import { analyzePhp } from '../src/php.ts'

test('missing paths are not read, positive PHP matches are rechecked', async () => {
  let reads = 0,
    stats = 0
  const files = projectReader({
    stat: async (path) => {
      stats++
      return { kind: path === 'bad' ? 'missing' : 'file', mtime: 1, size: 1 }
    },
    readFile: async () => ({ content: String(++reads) }),
    listDir: async () => assert.fail(),
  })
  assert.equal(await files.read('bad'), null)
  assert.equal(await files.read('composer.json'), '1')
  assert.equal(await files.read('composer.json'), '1')
  assert.equal(await files.read('src/User.php'), '2')
  assert.equal(await files.read('src/User.php'), '3')
  assert.equal(stats, 4)
})

test('disappearing files are tolerated, permission errors surface', async () => {
  const files = projectReader({
    stat: async () => ({ kind: 'file', size: 1, mtime: 1 }),
    readFile: async (path) => {
      throw new HostRequestError(path === 'missing' ? 'NOT_FOUND' : 'DENIED', 'test')
    },
    listDir: async () => assert.fail(),
  })
  assert.equal(await files.read('missing'), null)
  await assert.rejects(files.read('private'), { code: 'DENIED' })
})

test('switching projects during stat prevents subsequent reads and directory listings', async () => {
  for (const kind of ['file', 'directory'] as const) {
    const request = new AbortController()
    const files = projectReader({
      stat: async () => {
        request.abort()
        return { kind, mtime: 1, size: 1 }
      },
      readFile: async () => assert.fail('A cancelled lookup must not read another project'),
      listDir: async () => assert.fail('A cancelled lookup must not list another project'),
    })
    const lookup =
      kind === 'file' ? files.read('src/Book.php', request.signal) : files.list('src', request.signal)
    await assert.rejects(lookup, { name: 'AbortError' })
  }
})

test('a late Composer response cannot populate the metadata cache after a cancellation', async () => {
  const request = new AbortController()
  let count = 0
  const files = projectReader({
    stat: async () => ({ kind: 'file', mtime: 1, size: 1 }),
    readFile: async () => {
      request.abort()
      return { content: String(++count) }
    },
    listDir: async () => assert.fail(),
  })
  await assert.rejects(files.read('composer.json', request.signal), { name: 'AbortError' })
  assert.equal(await files.read('composer.json'), '2')
})

test('a use function can point to an arbitrary PHP file within the mapped namespace', async () => {
  const content = String.raw`<?php use function App\Shared\format; format(2);`
  const original = { content, path: 'src/Main.php', index: analyzePhp(content) }
  const data: Record<string, string> = {
    'composer.json': JSON.stringify({ autoload: { 'psr-4': { 'App\\': 'src/' } } }),
    'src/Shared/Utils.php': String.raw`<?php namespace App\Shared; function format($value) {}`,
  }
  const [hit] = await resolveDefinition(original.index.links.at(-1)!.target, {
    current: original,
    original,
    analyze: async (s) => analyzePhp(s),
    read: async (p) => data[p] ?? null,
    list: async (dir) => {
      assert.equal(dir, 'src/Shared')
      return ['note.txt', 'Utils.php']
    },
  })
  assert.equal(hit?.file.path, 'src/Shared/Utils.php')
})

test('namespace fallback is limited to 24 local PHP filenames', async () => {
  const composer = new Composer(
    async (path) =>
      path === 'composer.json' ? JSON.stringify({ autoload: { 'psr-4': { 'App\\': 'src/' } } }) : null,
    'web/index.php',
  )
  const candidates = await Array.fromAsync(
    composer.candidates('function', 'App\\Support\\util', async () => [
      '../x.php',
      '/root/test.php',
      'y\\test.php',
      'script.js',
      ...Array.from({ length: 50 }, (_, i) => 'file' + i + '.php'),
    ]),
  )
  assert.equal(candidates.filter((p) => p.startsWith('src/Support/file')).length, 24)
  assert.ok(candidates.every((p) => !p.includes('test.php') && !p.includes('x.php')))
})

test('skip oversized optional Composer indexes without dropping the PHP file size error', async () => {
  const files = projectReader({
    stat: async () => ({ kind: 'file', size: 2_000_001, mtime: 1 }),
    readFile: async () => {
      throw new HostRequestError('FILE_TOO_LARGE', 'too large')
    },
    listDir: async () => assert.fail(),
  })
  for (const path of [
    'vendor/composer/installed.json',
    'app/composer.lock',
    'deps/composer/autoload_classmap.php',
    'vendor/composer/autoload_psr4.php',
  ])
    assert.equal(await files.read(path), null)
  await assert.rejects(files.read('app/Service.php'), { code: 'FILE_TOO_LARGE' })
})
