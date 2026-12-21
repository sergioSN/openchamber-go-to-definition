import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { analyzePhp } from '../src/php.ts'
import { linkAt, normalizeLines, type Source } from '../src/symbols.ts'
import { LookupLimit, resolveDefinition } from '../src/resolve.ts'

const composer = JSON.stringify({
  autoload: {
    'psr-4': { 'App\\': 'src/' },
    files: ['src/common.php'],
  },
})
const definitions = {
  'composer.json': composer,
  'src/Order.php': String.raw`<?php namespace App;
    class Order {
      const MAX = 42;
      public function submit(): Receipt {}
      public static function create(): self {}
    }`,
  'src/Receipt.php': String.raw`<?php namespace App; class Receipt { public function printIt() {} }`,
  'src/common.php': String.raw`<?php namespace App\Support;
    function format($value) {}
    function order(): \App\Order {}
    const CURRENCY = 'EUR';`,
}

function source(content: string, path = 'src/Controller/Checkout.php'): Source {
  const clean = normalizeLines(content)
  return { path, content: clean, index: analyzePhp(clean) }
}

function lookup(input: string, more: Record<string, string> = {}, path?: string) {
  const files: Record<string, string> = { ...definitions, ...more }
  const pos = input.indexOf('|>') // caret marker
  assert.notEqual(pos, -1)
  const current = source(input.replace('|>', ''), path)
  const link = linkAt(current.index.links, pos)
  assert.ok(link, 'Expected a link at the caret in ' + input)
  return resolveDefinition(link.target, {
    original: current,
    current,
    analyze: async (content) => analyzePhp(content),
    read: async (name) => files[name] ?? null,
  })
}

async function lands(
  input: string,
  expectedPath: string,
  selected: string,
  more: Record<string, string> = {},
  path?: string,
) {
  const results = await lookup(input, more, path)
  assert.equal(results.length, 1, input)
  const { file, definition } = results[0]!
  assert.equal(file.path, expectedPath, input)
  assert.equal(file.content.slice(definition.from, definition.to), selected, input)
}

test('the demo project works through three files and an aliased import', async () => {
  const read = async (path: string) => readFile('examples/shop/' + path, 'utf8').catch(() => null)
  const path = 'src/Controller/Checkout.php'
  const original = source((await read(path))!, path)
  async function jump(current: Source, label: string) {
    const link = linkAt(current.index.links, current.content.lastIndexOf(label) + 1)!
    const [dest] = await resolveDefinition(link.target, {
      current,
      original,
      read,
      analyze: async (t) => analyzePhp(t),
    })
    assert.ok(dest)
    return [dest.file, dest.file.content.slice(0, dest.definition.from).split('\n').length] as const
  }
  const [pricing, line] = await jump(original, 'total(')
  assert.deepEqual([pricing.path, line], ['src/Service/Pricing.php', 13])
  const [discount, apply] = await jump(pricing, 'apply')
  assert.deepEqual([discount.path, apply], ['src/Support/Discount.php', 9])
  const [money, format] = await jump(original, 'formatPrice')
  assert.deepEqual([money.path, format], ['src/Support/money.php', 7])
})

const cases = [
  [String.raw`use App\|>Order;`, 'Order'],
  [String.raw`use App\Order as |>Sale;`, 'Order'],
  [String.raw`use App\Order as Sale; |>Sale::create();`, 'Order'],
  [String.raw`use App\Order as Sale; Sale::|>create();`, 'create'],
  [String.raw`use App\{Receipt, Order as Sale}; Sale::cre|>ate();`, 'create'],
  [String.raw`use App\Order; $x=new Order; $x->|>submit();`, 'submit'],
  [String.raw`use App\Order; $x=$given ?? new Order(); $x->|>submit();`, 'submit'],
  [String.raw`use App\Order; $x=$flag ? new Order() : null; $x?->|>submit();`, 'submit'],
  [
    String.raw`use App\Order; $x=match($id) { 1 => Order::create(), default => null }; $x?->|>submit();`,
    'submit',
  ],
  [String.raw`use App\Order; class A { static Order $o; function f(){ self::$o->|>submit(); } }`, 'submit'],
  [String.raw`use App\Order; (new Order())->|>submit();`, 'submit'],
  [String.raw`use App\Order; function run(?Order $o) { $o?->|>submit(); }`, 'submit'],
  [
    String.raw`use App\Order; class A { function __construct(private readonly Order $o){} function x(){ $this->o->|>submit(); } }`,
    'submit',
  ],
  [String.raw`use App\Order; class A { private Order $o; function x(){ $this->o->|>submit(); } }`, 'submit'],
  [
    String.raw`use App\Order; class A { private $o; function __construct(Order $o){ $this->o=$o; } function x(){ $this->o->|>submit(); } }`,
    'submit',
  ],
  [
    String.raw`use App\Order; class A { /** @var Order */ private $o; function x(){ $this->o->|>submit(); } }`,
    'submit',
  ],
  [String.raw`use App\Order; /** @param Order $o */ function run($o) { $o->|>submit(); }`, 'submit'],
  [String.raw`use App\Order; /** @var Order $o */ $o=find(); $o->|>submit();`, 'submit'],
  [String.raw`use App\Order; Order::create()->|>submit();`, 'submit'],
  [String.raw`use App\Order; Order::|>MAX;`, 'MAX'],
  [String.raw`\App\Order::|>create();`, 'create'],
  [String.raw`use App as Domain; Domain\Order::|>create();`, 'create'],
  [String.raw`use function App\Support\order; order()->|>submit();`, 'submit'],
  [String.raw`use App\Order; $o = new Order(); $f=fn()=>$o->|>submit();`, 'submit'],
  [String.raw`use App\Order; $o = new Order(); $f=function() use($o){$o->|>submit();};`, 'submit'],
] as const
for (const [body, expected] of cases) {
  test('class and method lookup — ' + body, async () => {
    await lands('<?php namespace Demo; ' + body, 'src/Order.php', expected)
  })
}

test('typed call chains cross additional PSR-4 files', async () => {
  await lands(
    String.raw`<?php use App\Order; Order::create()->submit()->|>printIt();`,
    'src/Receipt.php',
    'printIt',
  )
})

test('typed exceptions can point into an imported exception class', async () => {
  await lands(
    String.raw`<?php use App\DomainException as Problem; try {} catch (Problem|\RuntimeException $error) { $error->|>details(); }`,
    'src/DomainException.php',
    'details',
    {
      'src/DomainException.php': String.raw`<?php namespace App; class DomainException extends \Exception { function details(){} }`,
    },
  )
})

test('ordinary helpers in projects without a Composer manifest can be followed', async () => {
  for (const path of ['src/Billing/helpers.php', 'app/Billing/functions.php']) {
    await lands(String.raw`<?php use function Shop\Billing\total; |>total($items);`, path, 'total', {
      'composer.json': '',
      [path]: String.raw`<?php namespace Shop\Billing; function total($items){}`,
    })
  }
})

test('Unicode names and CRLF line endings keep the definition span on the declared name', async () => {
  await lands(
    String.raw`<?php use App\Catálogo; /* 🛍 */ Catálogo::|>añadir();`,
    'src/Catálogo.php',
    'añadir',
    {
      'src/Catálogo.php':
        '<?php\r\nnamespace App;\r\nclass Catálogo { /* 🛍 */ static function añadir(){} }\r\n',
    },
  )
})
test('unqualified, fully qualified and namespace-relative names', async () => {
  await lands(String.raw`<?php namespace App; Order::|>create();`, 'src/Order.php', 'create')
  await lands(String.raw`<?php namespace App; namespace\Order::|>create();`, 'src/Order.php', 'create')
  await lands(String.raw`<?php namespace App; \App\Order::|>create();`, 'src/Order.php', 'create')
})

test('functions, grouped imports, function aliases and constants use independent tables', async () => {
  for (const body of [
    String.raw`use function App\Support\|>format;`,
    String.raw`use function App\Support\format as money; |>money(1);`,
    String.raw`use function App\Support\{format as f, order}; |>f(1);`,
    String.raw`use App\{Order as F, function Support\format as F}; |>F(1);`,
    String.raw`use App\Support as Util; |>Util\format(1);`,
    String.raw`\App\Support\|>format(1);`,
  ])
    await lands('<?php namespace Demo; ' + body, 'src/common.php', 'format')
  await lands(
    String.raw`<?php use const App\Support\CURRENCY as CUR; echo |>CUR;`,
    'src/common.php',
    'CURRENCY',
  )
})

test('namespace blocks do not share their aliases', async () => {
  await lands(
    String.raw`<?php namespace X {use App\Receipt as A;} namespace Y {use App\Order as A; A::|>create();}`,
    'src/Order.php',
    'create',
  )
})

test('self, static and parent choose the appropriate class', async () => {
  for (const name of ['self', 'static', 'parent']) {
    await lands(
      String.raw`<?php use App\Order; class Child extends Order { function x(){ ${name}::|>create(); }}`,
      'src/Order.php',
      'create',
    )
  }
})

test('class methods override traits, then parents', async () => {
  const files = { 'src/Tools.php': '<?php namespace App; trait Tools {function submit(){}}' }
  const before = String.raw`<?php namespace App; class Child extends Order {use Tools; function x(){$this->|>submit();}`
  await lands(before + '}', 'src/Tools.php', 'submit', files)
  await lands(before + 'function submit(){}}', 'src/Controller/Checkout.php', 'submit', files)
})

test('union types produce choices instead of picking an arbitrary class', async () => {
  const hits = await lookup(String.raw`<?php namespace App; function x(Order|Other $o){ $o->|>submit(); }`, {
    'src/Other.php': '<?php namespace App; class Other {function submit(){}}',
  })
  assert.deepEqual(
    hits.map((x) => x.file.path),
    ['src/Order.php', 'src/Other.php'],
  )
})

test('references in strings or comments and untyped dynamic calls are not links', () => {
  const input = String.raw`<?php use App\Order; // Order::create()
    echo 'Order::create()'; /* Order::create() */ $unknown->submit(); Order::$fn();`
  const links = analyzePhp(input).links
  assert.deepEqual(
    links.map((l) => input.slice(l.from, l.to)),
    ['App\\Order', 'Order'],
  )
})
test('wrong namespace, wrong member case for constants, and inheritance cycles fail closed', async () => {
  assert.deepEqual(
    await lookup(String.raw`<?php use App\Order; Order::|>create();`, {
      'src/Order.php': '<?php namespace Other; class Order {function create(){}}',
    }),
    [],
  )
  assert.deepEqual(await lookup(String.raw`<?php use App\Order; Order::|>max;`), [])
  assert.deepEqual(
    await lookup(String.raw`<?php use App\Order; Order::|>create();`, {
      'src/Order.php': '<?php namespace App; class Order extends Order {}',
    }),
    [],
  )
})

test('when returning to the original file, the unsaved buffer is authoritative', async () => {
  const original = source('<?php namespace App; class Order {public function next(){}}', 'src/Order.php')
  const current = source('<?php namespace App; Order::next();')
  const [result] = await resolveDefinition(current.index.links.at(-1)!.target, {
    current,
    original,
    read: async () => assert.fail('disk read'),
    analyze: async () => assert.fail('parse'),
  })
  assert.equal(result?.file, original)
})

test('navigation is bounded and can be superseded', async () => {
  const current = source('<?php missing();')
  const args = {
    current,
    original: current,
    analyze: async (s: string) => analyzePhp(s),
    read: async (path: string) =>
      path === 'composer.json'
        ? JSON.stringify({ autoload: { files: Array.from({ length: 100 }, (_, i) => i + '.php') } })
        : null,
  }
  const target = current.index.links[0]!.target
  await assert.rejects(resolveDefinition(target, args), LookupLimit)
  await assert.rejects(resolveDefinition(target, { ...args, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  })
})
test('Composer generated PSR-4 maps resolve vendor interfaces, inherited methods and constants', async () => {
  const files = {
    'vendor/composer/autoload_psr4.php': String.raw`<?php
    return array(
        'Example\\Console\\' => array($vendorDir . '/example/other', $vendorDir . '/example/console'),
    );`,
    'vendor/example/console/Input/Options.php': String.raw`<?php namespace Example\Console\Input; interface Options { public function getOption(string $name); }`,
    'vendor/example/console/Command.php': String.raw`<?php namespace Example\Console; class Command { public function addOption(){} }`,
    'vendor/example/console/Input/Flag.php': String.raw`<?php namespace Example\Console\Input; class Flag { const REQUIRED=1; }`,
  }
  const header = String.raw`<?php namespace Project\Console; use Example\Console\Input\Options; use Example\Console\Command; use Example\Console\Input\Flag; `
  const path = 'vendor/example/console/Input/Options.php'
  await lands(header + 'function run(|>Options $in){}', path, 'Options', files)
  await lands(header + 'function run(Options $in){ $in->|>getOption("name"); }', path, 'getOption', files)
  await lands(
    header + 'class Export extends Command {function configure(){ $this->|>addOption(); }}',
    'vendor/example/console/Command.php',
    'addOption',
    files,
  )
  await lands(header + 'Flag::|>REQUIRED;', 'vendor/example/console/Input/Flag.php', 'REQUIRED', files)
})
test('Composer class maps handle legacy files under custom vendor-dir and project paths', async () => {
  const files = {
    'sub/composer.json': JSON.stringify({ config: { 'vendor-dir': 'deps' } }),
    'sub/deps/composer/autoload_classmap.php': String.raw`<?php
    return array(
      'Tools\\Report' => $vendorDir . '/example/reports/lib/all.php',
      'Local\\Report' => $baseDir . '/old/reports.php',
    );`,
    'sub/deps/example/reports/lib/all.php': String.raw`<?php namespace Tools; class Report {}`,
    'sub/old/reports.php': String.raw`<?php namespace Local; class Report {}`,
  }
  await lands(
    String.raw`<?php new \Tools\|>Report();`,
    'sub/deps/example/reports/lib/all.php',
    'Report',
    files,
    'sub/src/Job.php',
  )
  await lands(
    String.raw`<?php new \Local\|>Report();`,
    'sub/old/reports.php',
    'Report',
    files,
    'sub/src/Job.php',
  )
})
test('lock metadata supplies regular and dev packages when installed.json is unavailable', async () => {
  for (const field of ['packages', 'packages-dev']) {
    const files = {
      'composer.lock': JSON.stringify({
        [field]: [{ name: 'example/console', autoload: { 'psr-4': { 'Example\\Console\\': '' } } }],
      }),
      'vendor/example/console/Input.php': String.raw`<?php namespace Example\Console; interface Input { function option(); }`,
    }
    await lands(
      String.raw`<?php use Example\Console\Input; function run(Input $in){$in->|>option();}`,
      'vendor/example/console/Input.php',
      'option',
      files,
    )
    assert.deepEqual(await lookup(String.raw`<?php new \Example\Console\|>Missing();`, files), [])
  }
})
test('report the expected dependency path only when the mapped PHP file is absent', async () => {
  const missing: string[] = []
  const current = source(
    String.raw`<?php use Example\Console\Options; function run(Options $input){ $input->getOption(); }`,
  )
  const target = linkAt(current.index.links, current.content.indexOf('getOption'))!.target
  const path = 'vendor/example/console/Options.php'
  const files: Record<string, string> = {
    'composer.lock': JSON.stringify({
      packages: [{ name: 'example/console', autoload: { 'psr-4': { 'Example\\Console\\': '' } } }],
    }),
  }
  const run = () =>
    resolveDefinition(target, {
      current,
      original: current,
      analyze: async (t) => analyzePhp(t),
      read: async (p) => files[p] ?? null,
      missingDependency: (file) => missing.push(file),
    })
  assert.deepEqual(await run(), [])
  assert.deepEqual(missing, [path])
  files[path] = String.raw`<?php namespace Example\Console; interface Options {}`
  files['vendor/composer/autoload_psr4.php'] = String.raw`<?php
    'Example\\Console\\' => array($vendorDir . '/example/other', $vendorDir . '/example/console'),
  `
  assert.deepEqual(await run(), [])
  assert.deepEqual(missing, [path])
})
for (const vendor of ['vendor', 'deps']) {
  test('a second jump from ' + vendor + ' uses the project maps, including for diagnostics', async () => {
    const original = source(String.raw`<?php new \First\Client();`, 'src/Run.php')
    const path = vendor + '/example/second/Base.php'
    const current = source(
      String.raw`<?php namespace First; class Client extends \Second\Base {}`,
      vendor + '/example/first/Client.php',
    )
    const target = linkAt(current.index.links, current.content.indexOf('Base'))!.target
    const files: Record<string, string> = {
      'composer.json': JSON.stringify({ config: { 'vendor-dir': vendor } }),
      [vendor + '/example/first/composer.json']: JSON.stringify({ name: 'example/first' }),
      [vendor + '/composer/autoload_psr4.php']: String.raw`<?php
          'Second\\' => array($vendorDir . '/example/second'),
      `,
      [path]: String.raw`<?php namespace Second; class Base {}`,
    }
    const hints: string[] = []
    const run = () =>
      resolveDefinition(target, {
        current,
        original,
        analyze: async (t) => analyzePhp(t),
        read: async (p) => files[p] ?? null,
        missingDependency: (file) => hints.push(file),
      })
    assert.equal((await run())[0]?.file.path, path)
    assert.deepEqual(hints, [])
    delete files[path]
    assert.deepEqual(await run(), [])
    assert.deepEqual(hints, [path])
  })
}
test('Composer generated paths never evaluate code or escape the project', async () => {
  const reads: string[] = []
  const current = source(String.raw`<?php new \Bad\Thing();`)
  const target = current.index.links.at(-1)!.target
  await resolveDefinition(target, {
    current,
    original: current,
    analyze: async (t) => analyzePhp(t),
    read: async (p) => {
      reads.push(p)
      if (p.endsWith('autoload_psr4.php'))
        return String.raw`<?php
        'Bad\\' => array($baseDir . '/../outside', $vendorDir . '/.git', getenv('SECRET')),
        'Bad\\' => array($baseDir . '/ignore' . run()),
      `
      if (p.endsWith('autoload_classmap.php'))
        return String.raw`<?php
        'Bad\\Thing' => $vendorDir . '/../../secret.php',
        'Bad\\Thing' => $baseDir . '/.env',
        'Bad\\Thing' => $baseDir . '/wrong.php' . run(),
      `
      return null
    },
  })
  assert.ok(reads.some((p) => p.endsWith('autoload_psr4.php')))
  assert.ok(
    !reads.some(
      (p) =>
        p.includes('..') ||
        p.includes('.git') ||
        p.includes('ignore') ||
        p.includes('wrong') ||
        p.includes('.env'),
    ),
  )
})
