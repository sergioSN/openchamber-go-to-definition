import test from 'node:test'
import assert from 'node:assert/strict'
import { Composer, projectFile, relativePath } from '../src/composer.ts'

test('normalizes SDK paths without granting access to external files', () => {
  assert.equal(projectFile('src/Index.php', '/repo'), 'src/Index.php')
  assert.equal(projectFile('/repo/src/Index.php', '/repo/'), 'src/Index.php')
  assert.equal(projectFile('/repo2/src/Index.php', '/repo'), null)
  assert.equal(projectFile('/src/Index.php', '/'), 'src/Index.php')
  assert.equal(projectFile('C:\\repo\\src\\Index.php', 'C:\\repo'), 'src/Index.php')
  for (const path of [
    '~/abc',
    'dir/../abc',
    'test\\x',
    '/etc/passwd',
    'phar://x',
    'c:/repo',
    'file:\0',
    'src/.git/config',
  ]) {
    assert.equal(relativePath('app', path), null, path)
  }
  assert.equal(relativePath('a//b', './', 'c.php'), 'a/b/c.php')
})

async function candidates(config: unknown, name: string, path = 'src/Foo.php') {
  const instance = new Composer(
    async (name) => (name === 'composer.json' ? JSON.stringify(config) : null),
    path,
  )
  return Array.fromAsync(instance.candidates('class', name))
}
test('more specific prefixes win across psr-4, fallback directories and autoload-dev', async () => {
  const results = await candidates(
    {
      autoload: { 'psr-4': { '': 'lib/', 'App\\': ['one/', 'two/'] } },
      'autoload-dev': { 'psr-4': { 'App\\Test\\': 'tests/' } },
    },
    'App\\Test\\Factory',
  )
  assert.deepEqual(results.slice(0, 4), [
    'tests/Factory.php',
    'one/Test/Factory.php',
    'two/Test/Factory.php',
    'lib/App/Test/Factory.php',
  ])
})
test('untrusted Composer paths cannot escape or request arbitrary files', async () => {
  const checked: string[] = []
  const composer = new Composer(async (path) => {
    checked.push(path)
    return path === 'composer.json'
      ? JSON.stringify({
          config: { 'vendor-dir': '../bad' },
          autoload: {
            'psr-4': { 'ABC\\': ['..', '/root', 'https://outside.org', 'ok/'] },
            files: ['/bad.php', '../bad.php', '.env', 'src/functions.php'],
          },
        })
      : null
  }, 'src/Test.php')
  const results = await Array.fromAsync(composer.candidates('function', 'ABC\\name'))
  assert.ok(results.includes('ok/name.php'))
  assert.ok(results.includes('src/functions.php'))
  assert.ok(results.every((path) => !!relativePath(path) && path.endsWith('.php') && !path.includes('bad')))
  assert.ok(checked.every((p) => p.endsWith('composer.json')))
})

test('nested composer projects and dependency metadata are resolved relative to their package', async () => {
  const composer = new Composer(async (path) => {
    if (path === 'sub/composer.json')
      return JSON.stringify({
        autoload: { 'psr-4': { 'App\\': 'classes/' } },
        config: { 'vendor-dir': 'deps' },
      })
    if (path === 'sub/deps/composer/installed.json')
      return JSON.stringify({
        packages: [
          { name: 'other/lib', autoload: { 'psr-4': { 'Another\\': 'src/' }, files: ['bootstrap.php'] } },
          { name: 'vendor/sdk', autoload: { 'psr-4': { 'Vendor\\': 'src/' }, files: ['functions.php'] } },
        ],
      })
    return null
  }, 'sub/src/Web/File.php')
  const [first] = await Array.fromAsync(composer.candidates('class', 'App\\Handler'))
  assert.equal(first, 'sub/classes/Handler.php')
  const classPaths = await Array.fromAsync(composer.candidates('class', 'Vendor\\Client'))
  assert.ok(classPaths.includes('sub/deps/vendor/sdk/src/Client.php'))
  const files = await Array.fromAsync(composer.candidates('function', 'Vendor\\get'))
  assert.ok(files.includes('sub/deps/vendor/sdk/functions.php'))
  assert.ok(!files.includes('sub/deps/other/lib/bootstrap.php'))
})
test('a project without a manifest still has conventional paths', async () => {
  const invalid = new Composer(async () => 'not JSON', 'lib/index.php')
  assert.ok(
    (await Array.fromAsync(invalid.candidates('class', 'App\\Domain\\X'))).includes('src/Domain/X.php'),
  )
})
