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
const archive = resolve('dist/openchamber-go-to-definition.zip')
const screenshots = process.env.SCREENSHOTS === '1'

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
    locale: 'es-ES',
    viewport: { width: 1760, height: 790 },
    deviceScaleFactor: screenshots ? 2 : 1,
  })
  page.setDefaultTimeout(25_000)
  page.on('pageerror', (err) => guestErrors.push(err.message))
  page.on('response', (resp) => {
    if (!new URL(resp.url()).pathname.endsWith('/api/guests/go-to-definition/files')) return
    if (!resp.ok()) guestErrors.push('Host file request failed with ' + resp.status())
    operations.add(resp.request().postDataJSON().op)
  })
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = async (name) => button(name).click()
  await page.goto(url)
  await button('Configuración').waitFor()
  await click('Elegir proyecto')
  await page.getByRole('option', { name: /Añadir proyecto/ }).click()
  await click('Añadir')
  await button('shop').waitFor()
  console.log('Opened a disposable copy of examples/shop')
  await click('Configuración')
  await click('Izquierda')
  const auto = button(/^Guardado automático de archivos/)
  if ((await auto.getAttribute('aria-pressed')) === 'true') await auto.click()
  await click('Extensiones')
  await click(/^Añadir extensión Carpeta/)
  await page.getByRole('textbox', { name: 'Carpeta, ZIP o URL' }).fill(archive)
  await click(/^Añadir extensión desde/)
  await click(/Permitir y (activar|habilitar)/i)
  await button(/^Activado Go to Definition/).waitFor()
  await click('Cerrar configuración')
  console.log('Installed the ZIP with the files permission')
  await click('Archivos')
  await click('src')
  await click('Controller')
  await click('Checkout.php')
  const editor = () =>
    page.frames().find((f) => f.url().includes('/guest-files/') && f.url().includes('/editor/index.html'))
  await until(editor, 'the extension frame', 20_000)
  const frame = editor()
  const ready = () => frame.locator('#editor[aria-busy="false"]').waitFor()
  const symbol = (name) => frame.locator('.cm-content').getByText(name, { exact: true }).last()
  async function expectFile(name, token, line) {
    await frame.waitForFunction(
      ([name, token]) =>
        document.querySelector('#path')?.textContent.trim().endsWith(name) &&
        (!token || document.querySelector('.cm-definition')?.textContent === token),
      [name, token],
    )
    if (line) assert.match(await frame.locator('#position').innerText(), new RegExp('Lín. ' + line + ','))
    assert.equal(await frame.locator('#readonly').isVisible(), name !== 'Checkout.php')
    console.log('Opened', name, token ?? '', line ?? '')
  }
  async function capture(name) {
    if (!screenshots) return
    // Let the installation notice disappear before capturing the status bar.
    await page.locator('[data-sonner-toast]').first().waitFor({ state: 'hidden' })
    const panel = page
      .getByRole('complementary')
      .filter({ has: button('Alternar árbol de archivos') })
      .last()
    const box = await panel.boundingBox()
    assert(box && box.width > 300)
    await mkdir('docs/images', { recursive: true })
    await page.screenshot({ path: 'docs/images/' + name + '.png', clip: box, animations: 'disabled' })
  }
  await expectFile('Checkout.php')
  await frame.getByText('Clic en un símbolo o F12', { exact: true }).waitFor()
  await symbol('total').hover()
  await frame.locator('.cm-link').waitFor()
  await capture('call')
  await symbol('total').click()
  await expectFile('Pricing.php', 'total', 13)
  await capture('definition')
  await frame.locator('#path').click()
  await frame.getByText('Ruta copiada', { exact: true }).waitFor()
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
  await click('Vista previa')
  await page.locator('.cm-content').filter({ hasText: 'function notify' }).first().waitFor()
  assert.equal(await readFile(source, 'utf8'), original)
  console.log('Verified search, wrap, multiple matches, long-distance scrolling and handoff to source')
  await click('Vista previa')
  await until(() => editor() && editor() !== frame, 'a new extension frame')
  const reopened = editor()
  await reopened.locator('#editor[aria-busy="false"]').waitFor()
  await reopened.locator('#wrap[aria-pressed="true"]').waitFor()
  await reopened.locator('.cm-lineWrapping').waitFor()
  await reopened.locator('.cm-content').getByText('notify', { exact: true }).waitFor()
  console.log('Verified handoff back to the extension and device preferences')
  assert.deepEqual(guestErrors, [])
  assert(operations.has('read') && !operations.has('write'))
}

try {
  await run()
} catch (err) {
  if (page) await page.screenshot({ path: 'dist/web-failure.png' }).catch(() => {})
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
