import { readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'

const common = {
  bundle: true,
  minify: true,
  target: 'es2022',
  format: 'iife',
  charset: 'utf8',
  platform: 'browser',
  metafile: true,
  legalComments: 'none',
}
// php-parser uses process.arch to choose its integer range, even in its
// browser build. Target 64-bit PHP without exposing any Node environment.
const worker = await build({
  ...common,
  entryPoints: ['src/analyze.worker.ts'],
  write: false,
  define: { 'process.arch': JSON.stringify('x64') },
})
const workerSource = worker.outputFiles[0].text
// Smoke-test the actual browser bundle without introducing Node globals.
let receive
let reply
runInNewContext(workerSource, {
  self: {
    addEventListener(event, callback) {
      if (event === 'message') receive = callback
    },
    postMessage(message) {
      reply = message
    },
  },
})
receive({ data: { id: 1, source: '<?php use Shop\\Pricing; Pricing::total();' } })
assert.equal(reply?.index?.links.at(-1)?.target.name, 'total', 'Bundled worker failed to parse a method call')
const editor = await build({
  ...common,
  entryPoints: ['src/main.ts'],
  outfile: 'editor/main.js',
  define: { PHP_WORKER: JSON.stringify(workerSource) },
})

// Ship the copyright and license of every dependency included in either bundle.
const packages = new Set()
for (const build of [worker, editor]) {
  for (const output of Object.values(build.metafile.outputs)) {
    for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
      if (!bytesInOutput) continue
      const dir = file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1]
      if (dir) packages.add(dir)
    }
  }
}
const notices = ['Third-party software included in editor/main.js']
for (const dir of [...packages].sort()) {
  const pkg = JSON.parse(await readFile(dir + '/package.json', 'utf8'))
  const license = await readFile(dir + '/LICENSE', 'utf8')
  notices.push(`--- ${pkg.name} ${pkg.version} (${pkg.license}) ---\n\n${license.trim()}`)
}
await writeFile('NOTICE', notices.join('\n\n') + '\n')
