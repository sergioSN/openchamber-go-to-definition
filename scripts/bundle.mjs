import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { zipSync, unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

const root = 'dist/extension'
const output = 'dist/openchamber-go-to-definition.zip'
const files = ['package.json', 'LICENSE', 'NOTICE', 'editor/index.html', 'editor/style.css', 'editor/main.js']
const entries = {}
await mkdir(root + '/editor', { recursive: true })
for (const path of files) {
  const contents = await readFile(path)
  entries[path] = contents
  await writeFile(root + '/' + path, contents)
}
const check = spawnSync(process.execPath, ['scripts/check.mjs', root], { stdio: 'inherit' })
if (check.status !== 0) throw check.error ?? new Error('SDK rejected the ZIP layout')
await writeFile(output, zipSync(entries, { level: 9, mtime: new Date(2026, 0, 1) }))
const extracted = unzipSync(await readFile(output))
assert.deepEqual(Object.keys(extracted), files)
for (const path of files) assert(entries[path].equals(extracted[path]))
console.log(output)
