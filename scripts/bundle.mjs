import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { zipSync, unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { commands } from '../src/lsp/protocol.ts'

const files = ['package.json', 'LICENSE', 'NOTICE', 'editor/index.html', 'editor/style.css', 'editor/main.js']
const entries = {}
const checksums = []
for (const path of files) entries[path] = await readFile(path)

async function pack(root, output, files) {
  await mkdir(root + '/editor', { recursive: true })
  for (const [path, contents] of Object.entries(files)) await writeFile(root + '/' + path, contents)
  const check = spawnSync(process.execPath, ['scripts/check.mjs', root], { stdio: 'inherit' })
  if (check.status !== 0) throw check.error ?? new Error('SDK rejected the ZIP layout')
  await writeFile(output, zipSync(files, { level: 9, mtime: new Date(2026, 0, 1) }))
  const zip = await readFile(output)
  const extracted = unzipSync(zip)
  assert.deepEqual(Object.keys(extracted), Object.keys(files))
  for (const [path, contents] of Object.entries(files)) assert(contents.equals(extracted[path]))
  checksums.push(createHash('sha256').update(zip).digest('hex') + '  ' + basename(output))
  console.log(output)
}
await pack('dist/extension', 'dist/openchamber-go-to-definition.zip', entries)

const manifest = JSON.parse(entries['package.json'].toString())
assert.deepEqual(manifest.openchamber.contributes.capabilities, ['files'])
assert.equal(manifest.openchamber.contributes.service, undefined)
manifest.openchamber.name += ' + LSP'
manifest.openchamber.contributes.service = {
  entry: 'service/main.js',
  runtime: 'host',
  permissions: { exec: [...new Set(Object.values(commands).map(([name]) => name))] },
}
const dir = 'node_modules/vscode-jsonrpc/'
const license = await readFile(dir + 'License.txt', 'utf8')
const thirdParty = await readFile(dir + 'thirdpartynotices.txt', 'utf8')
const pkg = JSON.parse(await readFile(dir + 'package.json', 'utf8'))
const normalize = (text) =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .trim()
const extra = `\n--- ${pkg.name} ${pkg.version} (${pkg.license}) in service/main.js ---\n\n${normalize(license)}\n\n${normalize(thirdParty)}\n`
const html = entries['editor/index.html'].toString().replace('<html lang="en">', '<html lang="en" data-lsp>')
assert.ok(html.includes('data-lsp'))
await pack('dist/lsp', 'dist/openchamber-go-to-definition-lsp.zip', {
  ...entries,
  'package.json': Buffer.from(JSON.stringify(manifest, null, 2) + '\n'),
  NOTICE: Buffer.from(entries.NOTICE.toString() + extra),
  'editor/index.html': Buffer.from(html),
  'service/main.js': await readFile('dist/lsp/service/main.js'),
})
await writeFile('dist/SHA256SUMS', checksums.join('\n') + '\n')
