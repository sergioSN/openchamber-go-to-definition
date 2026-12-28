// Real OpenChamber Web test, with a temporary home, project and extension.
// It never connects to a user's existing OpenChamber or edits the examples.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'

const binary = process.env.OPENCHAMBER_BIN || resolve('dist/host/node_modules/.bin/openchamber')
assert(existsSync(binary), 'Install @openchamber/web under dist/host or set OPENCHAMBER_BIN.')
const lsp = process.env.TEST_LSP === '1'
const archive =
  process.env.EXTENSION_SOURCE || resolve('dist/openchamber-go-to-definition' + (lsp ? '-lsp' : '') + '.zip')
const screenshots = process.env.SCREENSHOTS === '1'
const english = process.env.TEST_LOCALE === 'en'
const imageDir = english ? 'docs/images/en' : 'docs/images'
const lineLabel = (line) => new RegExp((english ? 'Ln ' : 'Lín. ') + line + ',')
const network = /^https:\/\//.test(archive)
  ? Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        /^(https?_proxy|no_proxy|ssl_cert_file|node_extra_ca_certs)$/i.test(key),
      ),
    )
  : {}

const address = '127.0.0.1'
const listener = createServer()
listener.listen(0, address)
await once(listener, 'listening')
const port = listener.address().port
listener.close()
await once(listener, 'close')
const url = `http://${address}:${port}`

// Keep the project outside the extension's repository. In particular, its
// ignored dist/ directory would hide the fixture from the real file tree.
const home = await mkdtemp(resolve(process.env.OPENCHAMBER_TEST_ROOT || tmpdir(), 'openchamber-test-'))
const shop = home + '/shop'
await cp('examples/shop', shop, { recursive: true })
await cp('examples/languages', shop + '/samples', { recursive: true })
// Direct SDK reads should work even if dependencies are hidden in the tree.
await writeFile(shop + '/.gitignore', '/vendor/\n')
await mkdir(shop + '/vendor/composer', { recursive: true })
await mkdir(shop + '/vendor/example/console/Input', { recursive: true })
await writeFile(
  shop + '/vendor/composer/autoload_psr4.php',
  String.raw`<?php
return array(
    'Example\\Console\\' => array($vendorDir . '/example/console'),
);
`,
)
await writeFile(
  shop + '/vendor/example/console/Input/InputInterface.php',
  String.raw`<?php
namespace Example\Console\Input;
interface InputInterface {
    public function getOption(string $name);
}`,
)
await writeFile(
  shop + '/vendor/example/console/Command.php',
  String.raw`<?php
namespace Example\Console;
class Command {
    public function addOption(string $name) {}
}`,
)
if (lsp) {
  await writeFile(shop + '/tsconfig.json', '{"compilerOptions":{"module":"commonjs","target":"ES2020"}}')
  await writeFile(
    shop + '/src/Controller/Receipt.ts',
    "import { load } from '../Service/Cart'\nconst cart = load()\ncart.checkout()\n",
  )
  await writeFile(
    shop + '/src/Service/Cart.ts',
    'export class Cart {\n  checkout() { return 100 }\n}\nexport function load(){return new Cart()}',
  )
}
for (const name of ['Email', 'Sms']) {
  const padding = name === 'Email' ? '// ...\n'.repeat(250) : ''
  await writeFile(
    shop + '/src/Service/' + name + '.php',
    `<?php\nnamespace Shop\\Service;\nclass ${name} {\n${padding} public function send() {}\n}\n`,
  )
}
const server = spawn(binary, ['serve', '--foreground', '--host', address, '--port', String(port)], {
  cwd: shop,
  env: {
    ...network,
    PATH: process.env.PATH,
    HOME: home,
    LANG: 'C.UTF-8',
    XDG_CONFIG_HOME: home + '/.config',
    XDG_DATA_HOME: home + '/.local/share',
    XDG_CACHE_HOME: home + '/.cache',
    XDG_STATE_HOME: home + '/.local/state',
    OPENCHAMBER_DATA_DIR: home + '/.openchamber',
    OPENCHAMBER_RELAY_HOST: 'off',
  },
  stdio: ['ignore', 'ignore', 'pipe'],
})
let browser
let page
let diagnostics = ''
server.stderr.on('data', (chunk) => {
  diagnostics = (diagnostics + chunk).slice(-2000)
})
const stopped = once(server, 'exit')
const guestErrors = []
const operations = new Set()
let serviceCalls = 0

async function until(assertion, label, timeout = 10_000) {
  const end = Date.now() + timeout
  do {
    if (server.exitCode !== null) throw Error('OpenChamber exited before ' + label)
    if (await assertion()) return
    await delay(100)
  } while (Date.now() < end)
  throw new Error('Timed out waiting for ' + label)
}

async function run() {
  await until(
    async () =>
      fetch(url).then(
        (r) => r.ok,
        () => false,
      ),
    'OpenChamber startup',
    60_000,
  )
  const executablePath =
    process.env.CHROME_BIN || ['/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync)
  browser = await chromium.launch({
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
    args: ['--disable-features=MacAppCodeSignClone', '--disable-dev-shm-usage'],
  })
  page = await browser.newPage({
    locale: english ? 'en-US' : 'es-ES',
    viewport: { width: 1760, height: 790 },
    deviceScaleFactor: screenshots ? 2 : 1,
  })
  page.setDefaultTimeout(25_000)
  page.on('pageerror', (err) => guestErrors.push(err.message))
  page.on('response', (resp) => {
    if (new URL(resp.url()).pathname.includes('/api/guests/go-to-definition/service/')) serviceCalls++
    if (!new URL(resp.url()).pathname.endsWith('/api/guests/go-to-definition/files')) return
    if (!resp.ok()) guestErrors.push('Host file request failed with ' + resp.status())
    operations.add(resp.request().postDataJSON().op)
  })
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = async (name) => button(name).click()
  // Keep the real extension installation and project APIs available when background
  // checks wait for the public network and starve the browser's loopback connections.
  await page.route(
    /\/api\/(?:openchamber\/(?:update-check|models-metadata)|opencode\/upgrade-status|source-control\/gitlab\/auth\/status)(?:\?|$)/,
    (route) => route.abort('internetdisconnected'),
  )
  await page.goto(url)
  await button(english ? 'Settings' : 'Configuración').waitFor()
  await click(english ? 'Choose project' : 'Elegir proyecto')
  await page.getByRole('option', { name: english ? /Add project/ : /Añadir proyecto/ }).click()
  await click(english ? 'Add' : 'Añadir')
  await button('shop').waitFor()
  console.log('Opened a disposable copy of examples/shop')
  await click(english ? 'Settings' : 'Configuración')
  await click(english ? 'Left' : 'Izquierda')
  const auto = button(english ? /^Auto-save files/ : /^Guardado automático de archivos/)
  if ((await auto.getAttribute('aria-pressed')) === 'true') await auto.click()
  await click(english ? 'Extensions' : 'Extensiones')
  await click(english ? /^Add extension Folder/ : /^Añadir extensión Carpeta/)
  await page
    .getByRole('textbox', { name: english ? 'Folder, ZIP, or URL' : 'Carpeta, ZIP o URL' })
    .fill(archive)
  await click(english ? /^Add extension from/ : /^Añadir extensión desde/)
  // Resolving a Git URL and preparing the permission prompt can take longer
  // than the editor interactions in a fresh OpenChamber profile.
  await button(english ? /Allow and enable/i : /Permitir y (activar|habilitar)/i).click({ timeout: 90_000 })
  await button(english ? /^Enabled Go to Definition/ : /^Activado Go to Definition/).waitFor({
    timeout: 60_000,
  })
  await click(english ? 'Close settings' : 'Cerrar configuración')
  const installSource = /^https:\/\//.test(archive) ? 'Git' : archive.endsWith('.zip') ? 'a ZIP' : 'a folder'
  console.log('Installed the', lsp ? 'optional LSP' : 'standard', 'package from', installSource)
  await click(english ? 'Files' : 'Archivos')
  const editor = () =>
    page.frames().find((f) => f.url().includes('/guest-files/') && f.url().includes('/editor/index.html'))
  await click('samples')
  await click('calls')
  for (const [source, word, destination, declaration, line] of [
    ['summary.js', 'cost', 'amount.js', 'subtotal', 1],
    ['receipt.ts', 'total', 'price.ts', 'calculate', 3],
    ['Cart.jsx', 'Price', 'Price.jsx', 'Price', 1],
    ['Cart.tsx', 'PriceTag', 'PriceTag.tsx', 'PriceTag', 1],
    ['Receipt.vue', 'calculate', 'price.ts', 'calculate', 3],
    ['receipt.py', 'total', 'price.py', 'calculate', 1],
    ['Receipt.java', 'total', 'Pricing.java', 'total', 4],
    ['Receipt.cs', 'Total', 'Pricing.cs', 'Total', 5],
    ['receipt.go', 'Total', 'price.go', 'Total', 3],
    ['main.rs', 'total', 'price.rs', 'calculate', 1],
  ]) {
    await click(source)
    await until(
      async () => {
        const current = editor()
        if (!current) return false
        return current
          .locator('#path')
          .textContent({ timeout: 500 })
          .then(
            (t) => t.trim().endsWith(source),
            () => false,
          )
      },
      'the editor for ' + source,
      20000,
    )
    const active = editor()
    await active.locator('#editor[aria-busy="false"]').waitFor()
    assert.equal(await active.locator('#lsp').isVisible(), lsp)
    assert.equal(await active.locator('#lsp').getAttribute('aria-pressed'), 'false')
    const token = active.locator('.cm-content').getByText(word, { exact: true }).last()
    await token.hover()
    await active.locator('.cm-link').waitFor({ timeout: 4000 })
    if (source === 'Receipt.vue') await capture('vue-call')
    await token.click()
    await active.waitForFunction(
      ([path, word]) =>
        document.querySelector('#path')?.textContent.trim().endsWith(path) &&
        document.querySelector('.cm-definition')?.textContent === word,
      [destination, declaration],
    )
    assert.match(await active.locator('#position').innerText(), lineLabel(line))
    assert.equal(await active.locator('.cm-content').getAttribute('contenteditable'), 'false')
    console.log(source, '→', destination, line)
    if (source === 'Receipt.vue') {
      await capture('vue-definition')
      await active.locator('.cm-content').getByText('subtotal', { exact: true }).last().click()
      await active
        .locator('.cm-definition')
        .getByText('subtotal', { exact: true })
        .or(active.locator('.cm-definition', { hasText: 'subtotal' }))
        .first()
        .waitFor()
      assert.match(await active.locator('#path').textContent(), /amount\.js$/)
    }
    await active.locator('#origin').click()
    assert.equal(await active.locator('.cm-content').getAttribute('contenteditable'), 'true')
  }
  await click('samples')
  await click('src')
  await click('Controller')
  assert.equal(serviceCalls, 0)
  if (lsp) {
    await click('Receipt.ts')
    await until(
      async () =>
        editor()
          ?.locator('#path')
          .textContent({ timeout: 500 })
          .then(
            (t) => t.trim().endsWith('Receipt.ts'),
            () => false,
          ),
      'the LSP test editor',
    )
    const active = editor()
    await active.locator('#editor[aria-busy="false"]').waitFor()
    await active.locator('#lsp').click()
    await active.locator('#reject').click()
    await active.locator('#trust').waitFor({ state: 'hidden' })
    assert.equal(await active.locator('#lsp').getAttribute('aria-pressed'), 'false')
    await active.locator('#lsp').click()
    await page.keyboard.press('Escape')
    await active.locator('#trust').waitFor({ state: 'hidden' })
    assert.equal(await active.locator('#lsp').getAttribute('aria-pressed'), 'false')
    assert.equal(serviceCalls, 0)
    await active.locator('#lsp').click()
    await active.locator('#accept').click()
    await active.locator('#lsp[aria-pressed="true"]').waitFor()
    await active.locator('.cm-content').getByText('checkout', { exact: true }).click()
    await active.getByText('LSP · typescript-language-server', { exact: true }).waitFor()
    assert.match(await active.locator('#path').textContent(), /Cart\.ts$/)
    assert.equal(await active.locator('.cm-definition').textContent(), 'checkout')
    assert.ok(serviceCalls > 0)
    console.log('Verified opt-in, server lookup and exact selection via OpenChamber service proxy')
    await active.locator('#back').click()
  }
  await click('Checkout.php')
  await until(
    async () =>
      editor()
        ?.locator('#path')
        .textContent({ timeout: 500 })
        .then(
          (t) => t.trim().endsWith('Checkout.php'),
          () => false,
        ),
    'the extension frame',
    20_000,
  )
  const frame = editor()
  assert.equal(await frame.locator('#lsp').getAttribute('aria-pressed'), 'false')
  const ready = () => frame.locator('#editor[aria-busy="false"]').waitFor()
  const symbol = (name) => frame.locator('.cm-content').getByText(name, { exact: true }).last()
  async function expectFile(name, token, line) {
    await frame.waitForFunction(
      ([name, token]) =>
        document.querySelector('#path')?.textContent.trim().endsWith(name) &&
        (!token || document.querySelector('.cm-definition')?.textContent === token),
      [name, token],
    )
    if (line) assert.match(await frame.locator('#position').innerText(), lineLabel(line))
    assert.equal(await frame.locator('#readonly').isVisible(), name !== 'Checkout.php')
    console.log('Opened', name, token ?? '', line ?? '')
  }
  async function capture(name) {
    if (!screenshots) return
    // Let the installation notice disappear before capturing the status bar.
    await page.locator('[data-sonner-toast]').first().waitFor({ state: 'hidden' })
    const panel = page
      .getByRole('complementary')
      .filter({ has: button(english ? 'Toggle file tree' : 'Alternar árbol de archivos') })
      .last()
    const box = await panel.boundingBox()
    assert(box && box.width > 300)
    if (name.startsWith('vue-')) box.height = Math.min(403, box.height)
    await mkdir(imageDir, { recursive: true })
    await page.screenshot({ path: imageDir + '/' + name + '.png', clip: box, animations: 'disabled' })
  }
  await expectFile('Checkout.php')
  await frame
    .getByText(english ? 'Click a symbol or press F12' : 'Clic en un símbolo o F12', { exact: true })
    .waitFor()
  if (lsp && process.env.TEST_MISSING_LSP === '1') {
    const before = serviceCalls
    await frame.locator('#lsp').click()
    await frame.locator('#accept').click()
    await frame.locator('#lsp[aria-pressed="true"]').waitFor()
    await symbol('total').click()
    await frame.getByText(english ? 'Local analysis' : 'Análisis local', { exact: true }).waitFor()
    assert.ok(serviceCalls > before)
    await expectFile('Pricing.php', 'total', 13)
    await frame.locator('#lsp').click()
    await frame.locator('#lsp[aria-pressed="false"]').waitFor()
    await frame.locator('#back').click()
    await expectFile('Checkout.php')
    console.log('Verified local fallback for a missing server')
  }
  await symbol('total').hover()
  await frame.locator('.cm-link').waitFor()
  await capture('call')
  await symbol('total').click()
  await expectFile('Pricing.php', 'total', 13)
  await capture('definition')
  await frame.locator('#path').click()
  await frame.getByText(english ? 'Path copied' : 'Ruta copiada', { exact: true }).waitFor()
  await symbol('apply').click()
  await expectFile('Discount.php', 'apply', 9)
  await frame.locator('#back').click()
  await expectFile('Pricing.php', 'total')
  await page.keyboard.press('Alt+ArrowLeft')
  await expectFile('Checkout.php')
  await page.keyboard.press('Alt+ArrowRight')
  await expectFile('Pricing.php', 'total')
  await frame.locator('#origin').click()
  await expectFile('Checkout.php')
  await symbol('formatPrice').click()
  await expectFile('money.php', 'money', 7)
  await frame.locator('#back').click()
  await expectFile('Checkout.php')
  await symbol('Pricing').click()
  await expectFile('Pricing.php', 'Pricing', 9)
  await frame.locator('#back').click()
  await frame.locator('#direct').click()
  await symbol('total').click()
  await expectFile('Checkout.php')
  await page.keyboard.press('F12')
  await expectFile('Pricing.php', 'total', 13)
  await symbol('apply').click()
  await expectFile('Pricing.php', 'total')
  await page.keyboard.press('F12')
  await expectFile('Discount.php', 'apply', 9)
  await frame.locator('#back').click()
  await expectFile('Pricing.php', 'total')
  await frame.locator('#back').click()
  await symbol('total').click({ modifiers: ['Control'] })
  await expectFile('Pricing.php', 'total', 13)
  await frame.locator('#back').click()
  await frame.locator('#direct').click()

  const source = shop + '/src/Controller/Checkout.php'
  const destination = shop + '/src/Service/Pricing.php'
  const original = await readFile(source, 'utf8')
  const target = await readFile(destination, 'utf8')
  const edit = '// temporary change'
  await frame.locator('.cm-content').focus()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText(edit)
  await frame.getByText(edit, { exact: true }).waitFor()
  await ready()
  await symbol('total').hover()
  await frame.locator('.cm-link').waitFor()
  await symbol('total').click()
  await expectFile('Pricing.php', 'total')
  assert.equal(await readFile(source, 'utf8'), original)
  await page.keyboard.press('Control+s')
  await until(async () => (await readFile(source, 'utf8')) === original + edit, 'the edited source on disk')
  assert.equal(await readFile(destination, 'utf8'), target)
  await frame.locator('#back').click()
  await expectFile('Checkout.php')
  await page.keyboard.press('Control+z')
  await frame.getByText(edit, { exact: true }).waitFor({ state: 'detached' })
  await ready()
  await page.keyboard.press('Control+s')
  await until(async () => (await readFile(source, 'utf8')) === original, 'undo on disk')
  assert.equal(await readFile(destination, 'utf8'), target)
  console.log('Verified manual save from a definition, undo, and no guest writes')
  await frame.locator('#wrap').click()
  await frame.locator('.cm-lineWrapping').waitFor()
  await frame.locator('#search').click()
  await frame.locator('.cm-search').waitFor()
  await page.keyboard.press('Escape')
  await frame.locator('.cm-search').waitFor({ state: 'detached' })
  await frame.locator('.cm-content').focus()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText(String.raw`<?php
use Example\Console\Input\InputInterface;
use Example\Console\Input\MissingInput;
use Example\Console\Command;
class ExportCommand extends Command {
    function configure() { $this->addOption('dry-run'); }
    function run(InputInterface $input) { $input->getOption('dry-run'); }
    function missing(MissingInput $input) {}
}`)
  await ready()
  for (const [label, file, line] of [
    ['InputInterface', 'Input/InputInterface.php', 3],
    ['getOption', 'Input/InputInterface.php', 4],
    ['addOption', 'Command.php', 4],
  ]) {
    await symbol(label).click()
    await expectFile('vendor/example/console/' + file, label, line)
    await frame.locator('#back').click()
    await expectFile('Checkout.php')
    await ready()
  }
  const missingServer = lsp && process.env.TEST_MISSING_LSP === '1'
  if (missingServer) {
    await frame.locator('#lsp').click()
    if (await frame.locator('#trust[open]').isVisible()) await frame.locator('#accept').click()
    await frame.locator('#lsp[aria-pressed="true"]').waitFor()
  }
  await symbol('MissingInput').click()
  await frame
    .locator('#status[data-kind=error]')
    .filter({ hasText: 'vendor/example/console/Input/MissingInput.php' })
    .waitFor()
  console.log('Verified Composer interface, typed method, inherited method and missing dependency path')
  if (missingServer) {
    assert.match(await frame.locator('#status').innerText(), /LSP/)
    await frame.locator('#lsp').click()
    await frame.locator('#lsp[aria-pressed="false"]').waitFor()
  }
  await frame.locator('.cm-content').focus()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText(String.raw`<?php
use Shop\Service\{Email, Sms};
function notify(Email|Sms $service) { $service->send(); }`)
  await ready()
  await symbol('send').click()
  await frame.locator('#choices').waitFor()
  assert.equal(await frame.locator('#choices li').count(), 2)
  await page.keyboard.press('Escape')
  await frame.locator('#choices').waitFor({ state: 'hidden' })
  await symbol('send').click()
  await frame.getByRole('button', { name: /Email\.php:254/ }).click()
  await expectFile('Email.php', 'send', 254)
  await until(
    () =>
      frame.locator('.cm-definition').evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return rect.top > 0 && rect.bottom < innerHeight
      }),
    'the declaration to scroll into view',
  )
  assert.equal(await frame.locator('.cm-content').getAttribute('contenteditable'), 'false')
  await click(english ? 'Preview' : 'Vista previa')
  await page.locator('.cm-content').filter({ hasText: 'function notify' }).first().waitFor()
  assert.equal(await readFile(source, 'utf8'), original)
  console.log('Verified search, wrap, multiple matches, long-distance scrolling and handoff to source')
  await click(english ? 'Preview' : 'Vista previa')
  await until(() => editor() && editor() !== frame, 'a new extension frame')
  const reopened = editor()
  await reopened.locator('#editor[aria-busy="false"]').waitFor()
  await reopened.locator('#wrap[aria-pressed="true"]').waitFor()
  await reopened.locator('.cm-lineWrapping').waitFor()
  await reopened.locator('.cm-content').getByText('notify', { exact: true }).waitFor()
  console.log('Verified handoff back to the extension and device preferences')
  assert.deepEqual(guestErrors, [])
  if (!lsp) assert.equal(serviceCalls, 0)
  assert(operations.has('read') && !operations.has('write'))
}

try {
  await run()
} catch (err) {
  if (page) await page.screenshot({ path: 'dist/web-failure.png' }).catch(() => {})
  const active = page?.frames().find((f) => f.url().includes('/guest-files/'))
  if (active)
    console.error({
      serviceCalls,
      state: await active
        .evaluate(() =>
          ['#path', '#status', '#position', '#trust[open]', '#lsp[aria-pressed="true"]'].map((selector) => [
            selector,
            document.querySelector(selector)?.textContent?.trim(),
          ]),
        )
        .catch(() => null),
    })
  console.error(guestErrors, diagnostics)
  throw err
} finally {
  await browser?.close()
  server.kill('SIGTERM')
  const stop = setTimeout(() => server.kill('SIGKILL'), 10_000)
  await stopped
  clearTimeout(stop)
  await rm(home, { recursive: true, force: true })
}
