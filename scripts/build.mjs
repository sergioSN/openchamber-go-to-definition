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
receive({ data: { id: 1, path: 'example.php', source: '<?php use Shop\\Pricing; Pricing::total();' } })
assert.equal(reply?.index?.links.at(-1)?.target.name, 'total', 'Bundled worker failed to parse a method call')
for (const [path, source] of [
  ['App.tsx', "import {total} from './cost'; const x=<span>{total()}</span>"],
  ['entry.py', 'from cost import total\ntotal()'],
  ['Main.java', 'import pricing.Cost; class Main {int x=Cost.total();}'],
  ['Main.cs', 'using Shop; class Main {public int Sum()=>Cost.total();}'],
  ['main.go', 'package main\nimport "shop/cost"\nfunc main(){cost.total()}'],
  ['main.rs', 'use crate::cost::total; fn main(){total();}'],
  ['App.vue', "<script setup>import {total} from './cost'</script><template>{{total()}}</template>"],
]) {
  receive({ data: { id: 2, path, source } })
  assert.equal(reply?.index?.links.at(-1)?.target.name, 'total', 'Worker smoke test failed for ' + path)
}
const editor = await build({
  ...common,
  // Keep the whitespace in CodeMirror's multiline snippets as JS escapes
  // so formatters and Git cannot change the shipped snippets' indentation.
  supported: { 'template-literal': false },
  entryPoints: ['src/main.ts'],
  outfile: 'editor/main.js',
  define: { ANALYSIS_WORKER: JSON.stringify(workerSource) },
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
  const license = await readFile(dir + '/LICENSE', 'utf8').catch(() => readFile(dir + '/LICENSE.md', 'utf8'))
  notices.push(
    `--- ${pkg.name} ${pkg.version} (${pkg.license}) ---\n\n${license
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+$/gm, '')
      .trim()}`,
  )
}
await writeFile('NOTICE', notices.join('\n\n') + '\n')

// Only the optional LSP ZIP contains the Node service. The default editor
// requires no service permission and contains no executable Node entry.
await build({
  entryPoints: ['src/lsp/service.ts'],
  outfile: 'dist/lsp/service/main.js',
  target: 'node22',
  bundle: true,
  platform: 'node',
  format: 'esm',
  banner: { js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" },
})
