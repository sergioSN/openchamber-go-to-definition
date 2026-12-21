// Node doesn't strip TypeScript inside node_modules. Bundle the official
// OpenChamber package checker without changing its validation or arguments.
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
const file = 'dist/check-guest.mjs'
await build({
  entryPoints: ['node_modules/@openchamber/sdk/scripts/check-guest.ts'],
  platform: 'node',
  format: 'esm',
  bundle: true,
  outfile: file,
})
const check = spawnSync(process.execPath, [file, process.argv[2] ?? '.'], { stdio: 'inherit' })
if (check.error) throw check.error
process.exitCode = check.status ?? 1
