// Optional integration test. Install typescript-language-server, typescript
// and pyright on PATH. Only this test's own generated projects are opened.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { positionAt } from '../src/lsp/protocol.ts'
const host = '127.0.0.1'
const listener = createServer()
listener.listen(0, host)
await once(listener, 'listening')
const port = listener.address().port
listener.close()
await once(listener, 'close')
const url = `http://${host}:${port}`
const home = await mkdtemp(resolve(process.env.OPENCHAMBER_TEST_ROOT || tmpdir(), 'definition-lsp-'))
const root = home + '/shop'
await mkdir(root)
const token = randomUUID()
const headers = { authorization: 'Bearer ' + token }
const service = spawn(process.execPath, [resolve('dist/lsp/service/main.js')], {
  cwd: home,
  env: {
    PATH: process.env.PATH,
    HOME: home,
    LANG: 'C.UTF-8',
    OPENCHAMBER_SERVICE_PORT: String(port),
    OPENCHAMBER_SERVICE_TOKEN: token,
  },
  stdio: ['ignore', 'inherit', 'inherit'],
})
const stopped = once(service, 'exit')
const run = async (path, content, word, original) => {
  const response = await fetch(url + '/definition', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      root,
      path,
      content,
      original,
      position: positionAt(content, content.lastIndexOf(word) + 1),
    }),
  })
  return { code: response.status, ...(await response.json()) }
}

try {
  const until = Date.now() + 10000
  while (
    !(await fetch(url + '/health', { headers }).then(
      (r) => r.ok,
      () => false,
    ))
  ) {
    if (Date.now() > until || service.exitCode !== null) throw new Error('Local service startup failed')
    await delay(50)
  }
  assert.equal((await fetch(url + '/health')).status, 401)
  assert.equal((await fetch(url + '/definition', { method: 'POST', body: '{}' })).status, 401)
  assert.equal((await fetch(url + '/unknown', { headers })).status, 404)
  assert.equal((await run('../other.ts', 'const price = total()', 'total')).code, 400)
  console.log('Verified local service readiness, request authentication and path checks')
  if (process.env.TEST_MISSING_LSP === '1') {
    await writeFile(root + '/entry.php', '<?php')
    const missing = await run('entry.php', '<?php check();', 'check')
    assert.equal(missing.status, 'unavailable', JSON.stringify(missing))
    assert.equal((await fetch(url + '/health', { headers })).status, 200)
    console.log('Missing PHP server reported, service still ready')
  }
  const cases = [
    [
      'entry.ts',
      'price.ts',
      'export class Price {\n  total(n:number) {return n * 2}\n}\nexport function load(){return new Price()}',
      "import {load} from './price'\nconst item = load()\nconsole.log('🛒',item.total(2))",
      'total',
      1,
      2,
    ],
    [
      'entry.py',
      'pricing.py',
      'class Pricing:\n    def total(self,n):\n        return n*2\n\ndef load():\n    return Pricing()\n',
      "from pricing import load\nitem = load()\nprint('🛒', item.total(2))",
      'total',
      1,
      8,
    ],
  ]
  await writeFile(root + '/tsconfig.json', '{"compilerOptions":{"module":"commonjs","target":"ES2020"}}')
  for (const [path, destination, source, buffer, word, line, character] of cases) {
    await writeFile(root + '/' + destination, source)
    await writeFile(root + '/' + path, '')
    const result = await run(path, buffer, word)
    assert.equal(result.status, 'ok', JSON.stringify(result))
    const [hit] = result.locations
    assert.deepEqual(hit?.path, destination, JSON.stringify(result))
    assert.deepEqual(hit.start, { line, character })
    const afterEdit = await run(path, '\n\n' + buffer, word)
    assert.deepEqual(afterEdit.locations, result.locations)
    const moved = await run(path, buffer, word, { path: destination, content: '\n\n' + source })
    assert.deepEqual(moved.locations[0]?.start, { line: line + 2, character }, JSON.stringify(moved))
    const fresh = await run(path, buffer, word)
    assert.deepEqual(fresh.locations, result.locations)
    console.log(
      path,
      '→',
      destination,
      word,
      'on line',
      line + 1,
      'with unsaved edits on both sides and no stale buffers',
    )
  }
} finally {
  service.kill('SIGTERM')
  const timer = setTimeout(() => service.kill('SIGKILL'), 3000)
  await stopped
  clearTimeout(timer)
  await rm(home, { recursive: true, force: true })
}
