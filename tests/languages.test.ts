import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { analyzeSource } from '../src/navigation/analyze.ts'
import { join } from '../src/navigation/paths.ts'
import { languages, languageFor } from '../src/languages.ts'
import { linkAt, type Source } from '../src/symbols.ts'
import { resolveDefinition } from '../src/resolve.ts'

type Project = Record<string, string>
function source(path: string, content: string): Source {
  return { path, content, index: analyzeSource(content, path) }
}

async function lookup(path: string, code: string, files: Project) {
  const pos = code.indexOf('|>')
  assert.notEqual(pos, -1)
  const current = source(path, code.replace('|>', ''))
  const link = linkAt(current.index.links, pos)
  assert.ok(link, 'Missing link in ' + code + ' — ' + JSON.stringify(current.index.links))
  const reads: string[] = []
  const results = await resolveDefinition(link.target, {
    current,
    original: current,
    position: pos,
    read: async (p) => {
      reads.push(p)
      return files[p] ?? null
    },
    list: async (dir) =>
      Object.keys(files)
        .filter((p) => (p.split('/').slice(0, -1).join('/') || '.') === dir)
        .map((p) => p.split('/').at(-1)!),
    analyze: async (s, p) => analyzeSource(s, p),
  })
  return { reads, results, link }
}

function jump(title: string, path: string, code: string, files: Project, target: string, name: string) {
  test(title, async () => {
    const { results, reads, link } = await lookup(path, code, files)
    const actual = results.map(({ file, definition: d }) => [file.path, file.content.slice(d.from, d.to)])
    assert.deepEqual(actual, [[target, name]], JSON.stringify({ code, reads, target: link.target, actual }))
  })
}

test('the manifest, language names and syntax front ends agree', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
  const patterns = pkg.openchamber.contributes.fileEditors.flatMap((e: { match: string[] }) => e.match)
  assert.deepEqual(
    patterns.sort(),
    Object.keys(languages)
      .map((ext) => '*.' + ext)
      .sort(),
  )
  for (const [suffix, entry] of Object.entries(languages)) {
    assert.equal(languageFor('source.' + suffix.toUpperCase()), entry[0])
    assert.doesNotThrow(() => analyzeSource('', 'source.' + suffix))
  }
  assert.equal(languageFor('x.ts.bak'), undefined)
})

const web = {
  'src/services/price.ts':
    'export function total(items:number) { return items * 4 } export const money = (x:number) => String(x)',
  'src/services/index.ts': "export {total as sum} from './price'; export * from './price'",
  'src/cart.ts': 'export default class Cart { public checkout() {} }',
  'src/App.vue': '<script setup lang="ts">const x = 1</script><template><strong>{{x}}</strong></template>',
  'src/ui/Item.tsx': 'export default function Item(){ return <span/> }',
  'src/utils.js': 'export function save() {}',
  'src/math.cjs': 'exports.add = (x,y)=>x + y',
  'src/repos.js': 'export const orders = {load() {return []}}',
  'tsconfig.json': '{ /* JSONC */ "compilerOptions": {"baseUrl":".","paths":{"@shop/*":["src/*"],},},}',
}
const price = 'src/services/price.ts'
jump(
  'TypeScript renamed import',
  'src/ui/App.ts',
  "import {total as price} from '../services/price'; |>price(3)",
  web,
  price,
  'total',
)
jump(
  'TypeScript click inside import',
  'src/ui/App.ts',
  "import {to|>tal as price} from '../services/price'; price(3)",
  web,
  price,
  'total',
)
jump(
  'TypeScript paths with comment and trailing comma',
  'src/ui/App.ts',
  "import {money} from '@shop/services/price'; |>money(2)",
  web,
  price,
  'money',
)
jump(
  'TypeScript directory, barrel and re-export',
  'src/App.ts',
  "import {sum} from './services'; |>sum(2)",
  web,
  price,
  'total',
)
jump(
  'TypeScript wildcard re-export',
  'src/App.ts',
  "import {money} from './services'; |>money(2)",
  web,
  price,
  'money',
)
jump(
  'NodeNext emitted file extensions',
  'src/fn.mts',
  "import {total} from './services/price.js'; |>total(1)",
  web,
  price,
  'total',
)
jump(
  'Default class and constructor injection',
  'src/App.ts',
  "import Basket from './cart'; class App { constructor(private cart:Basket){} run(){this.cart.|>checkout()} }",
  web,
  'src/cart.ts',
  'checkout',
)
jump(
  'Default import through new',
  'src/App.ts',
  "import Basket from './cart'; const x=new Basket(); x.|>checkout()",
  web,
  'src/cart.ts',
  'checkout',
)
jump(
  'Named JS object method',
  'src/App.js',
  "import {orders} from './repos'; orders.|>load()",
  web,
  'src/repos.js',
  'load',
)
jump(
  'React JSX component',
  'src/App.jsx',
  "import Product from './ui/Item'; export const App=()=> <|>Product />",
  web,
  'src/ui/Item.tsx',
  'Item',
)
jump(
  'React TSX event handler',
  'src/App.tsx',
  "import {save} from './utils'; const App=()=> <button onClick={|>save}/>",
  web,
  'src/utils.js',
  'save',
)
jump(
  'JavaScript namespace import',
  'src/call.mjs',
  "import * as utils from './utils.js'; utils.|>save()",
  web,
  'src/utils.js',
  'save',
)
jump(
  'CommonJS namespace require',
  'src/App.cjs',
  "const math=require('./math.cjs');math.|>add(1,2)",
  web,
  'src/math.cjs',
  'add',
)
jump(
  'CommonJS renamed destructuring',
  'src/App.cjs',
  "const {add: sum}=require('./math.cjs'); |>sum(1,2)",
  web,
  'src/math.cjs',
  'add',
)
jump(
  'Vue template expression',
  'src/Home.vue',
  `<script setup lang="ts">import {money} from './services/price'</script><template>{{ |>money(20) }}</template>`,
  web,
  price,
  'money',
)
jump(
  'Vue event',
  'src/Home.vue',
  `<script setup>import {save} from './utils'</script><template><button @click="|>save()">Buy</button></template>`,
  web,
  'src/utils.js',
  'save',
)
jump(
  'Vue kebab-case component',
  'src/Home.vue',
  `<script setup>import ShopCart from './App.vue'</script><template><|>shop-cart /></template>`,
  web,
  'src/App.vue',
  'script',
)
jump(
  'Local code remains navigable',
  'src/file.js',
  'const buy=()=>1; function go(){|>buy()}',
  {},
  'src/file.js',
  'buy',
)

const python = {
  'src/shop/billing/__init__.py': 'from .price import total as amount',
  'src/shop/billing/price.py':
    'def total(items):\n return 3 * items\n\nclass Service:\n def save(self):\n  pass\n',
  'src/shop/web/__init__.py': '',
  'src/shop/web/utils.py': 'async def format_price(value):\n return str(value)\n',
}
const page = 'src/shop/web/report.py',
  pyprice = 'src/shop/billing/price.py'
jump(
  'Python absolute alias',
  page,
  'from shop.billing.price import total as cost\n|>cost(3)',
  python,
  pyprice,
  'total',
)
jump(
  'Python relative import through package initializer',
  page,
  'from ..billing import amount\n|>amount(4)',
  python,
  pyprice,
  'total',
)
jump(
  'Python qualified module alias',
  page,
  'import shop.billing.price as prices\nprices.|>total(3)',
  python,
  pyprice,
  'total',
)
jump(
  'Python full dotted import',
  page,
  'import shop.billing.price\nshop.billing.price.|>total(3)',
  python,
  pyprice,
  'total',
)
jump(
  'Python typed method parameter',
  page,
  'from ..billing.price import Service\ndef place(s:Service):\n s.|>save()',
  python,
  pyprice,
  'save',
)
jump(
  'Python instance method',
  page,
  'from ..billing.price import Service as S\norder=S()\norder.|>save()',
  python,
  pyprice,
  'save',
)
jump(
  'Python import a sibling module',
  page,
  'from . import utils\nutils.|>format_price(12)',
  python,
  'src/shop/web/utils.py',
  'format_price',
)
jump(
  'Python class and self',
  page,
  'class Foo:\n def run(self): self.|>go()\n def go(self): pass',
  {},
  page,
  'go',
)

const javaPath = 'backend/src/main/java/com/shop/billing/Price.java'
const javaFiles = {
  [javaPath]:
    'package com.shop.billing; public class Price { public static int total(int items){return items;} public void run(){} }',
}
const client = 'backend/src/main/java/com/shop/ui/App.java'
jump(
  'Java static import',
  client,
  'package com.shop.ui; import static com.shop.billing.Price.total; class App { int f(){return |>total(3);} }',
  javaFiles,
  javaPath,
  'total',
)
jump(
  'Java wildcard package',
  client,
  'package com.shop.ui; import com.shop.billing.*; class App { int f(){return Price.|>total(3);} }',
  javaFiles,
  javaPath,
  'total',
)
jump(
  'Java typed field',
  client,
  'package com.shop.ui; import com.shop.billing.Price; class App{ Price price; void use(){this.price.|>run();} }',
  javaFiles,
  javaPath,
  'run',
)
jump(
  'Java construction',
  client,
  'package com.shop.ui; import com.shop.billing.Price; class App{ void use(){new Price().|>run();} }',
  javaFiles,
  javaPath,
  'run',
)
const csPath = 'src/Billing/Price.cs'
const csFiles = {
  [csPath]:
    'namespace Shop.Billing; public class Price { public static int Total(int n) => n; public int Sum() { return 42; } }',
}
const cs = 'src/Ui/App.cs'
jump(
  'C# using a namespace',
  cs,
  'using Shop.Billing; namespace Shop.Ui; public class App { public int Get() => Price.|>Total(2); }',
  csFiles,
  csPath,
  'Total',
)
jump(
  'C# alias and local new',
  cs,
  'using Tax = Shop.Billing.Price; namespace Shop.Ui; class App { int Buy(){var p = new Tax(); return p.|>Sum();} }',
  csFiles,
  csPath,
  'Sum',
)
jump(
  'C# using static',
  cs,
  'using static Shop.Billing.Price; namespace Shop.Ui; class App { int Buy(){return |>Total(1);} }',
  csFiles,
  csPath,
  'Total',
)
jump(
  'C# readonly field',
  cs,
  'using Shop.Billing; namespace Shop.Ui; class App { private readonly Price _p; int Buy(){return _p.|>Sum();} }',
  csFiles,
  csPath,
  'Sum',
)

const goFiles = {
  'go.mod': 'module example.com/shop\n\ngo 1.22\n',
  'pricing/money.go':
    'package pricing\nfunc Total(n int) int {return n}\ntype Cart struct {}\nfunc (c *Cart) Sum() int {return 1}',
  'cmd/local.go': 'package main\nfunc helper() {}',
}
jump(
  'Go import based on go.mod',
  'cmd/main.go',
  'package main\nimport "example.com/shop/pricing"\nfunc main(){pricing.|>Total(3)}',
  goFiles,
  'pricing/money.go',
  'Total',
)
jump(
  'Go import alias and struct',
  'cmd/main.go',
  'package main\nimport pay "example.com/shop/pricing"\nfunc main(){p:= &pay.Cart{}; p.|>Sum()}',
  goFiles,
  'pricing/money.go',
  'Sum',
)
jump(
  'Go typed variable',
  'cmd/main.go',
  'package main\nimport pay "example.com/shop/pricing"\nfunc run(p pay.Cart){p.|>Sum()}',
  goFiles,
  'pricing/money.go',
  'Sum',
)
jump(
  'Go sibling in the same package',
  'cmd/main.go',
  'package main\nfunc main(){|>helper()}',
  goFiles,
  'cmd/local.go',
  'helper',
)

const rustFiles = {
  'src/billing/mod.rs': 'pub mod price; pub use crate::billing::price::total;',
  'src/billing/price.rs':
    'pub fn total(x:u32)->u32 {x} pub struct Price {} impl Price {pub fn new()->Self{Self{}} pub fn buy(&self){} }',
  'src/other.rs': 'pub fn check(){}',
}
const rust = 'src/billing/price.rs'
jump(
  'Rust grouped imports and aliases',
  'src/main.rs',
  'use crate::billing::price::{total as cost, Price}; fn main(){|>cost(2);}',
  rustFiles,
  rust,
  'total',
)
jump(
  'Rust scoped call',
  'src/main.rs',
  'fn main(){crate::billing::price::|>total(1);}',
  rustFiles,
  rust,
  'total',
)
jump(
  'Rust pub use via mod.rs',
  'src/main.rs',
  'use crate::billing::total; fn main(){|>total(1);}',
  rustFiles,
  rust,
  'total',
)
jump(
  'Rust impl method after new',
  'src/main.rs',
  'use crate::billing::price::Price; fn main(){let a=Price::new(); a.|>buy();}',
  rustFiles,
  rust,
  'buy',
)
jump(
  'Rust super and sibling module',
  'src/ui.rs',
  'use super::other; fn main(){other::|>check();}',
  rustFiles,
  'src/other.rs',
  'check',
)
jump(
  'Rust mod declaration',
  'src/main.rs',
  'mod other; fn main(){other::|>check();}',
  rustFiles,
  'src/other.rs',
  'check',
)

test('relative imports may ascend within the project, never beyond its root', async () => {
  assert.equal(join('src/components', '../pricing'), 'src/pricing')
  assert.equal(join('src', '../index.ts'), 'index.ts')
  for (const path of [
    '../../secrets',
    '/root/private',
    'https://server/abc',
    'file:///root',
    'C:\\\\src',
    '~/.ssh',
    '../.git/config',
    'test\\z',
  ]) {
    assert.equal(join('src', path), null, path)
    const result = await lookup('src/foo.ts', "import {buy} from '" + path + "'; |>buy()", {})
    assert.deepEqual(result.results, [])
    assert.ok(result.reads.every((p) => p.endsWith('tsconfig.json') || p.endsWith('jsconfig.json')))
  }
})

test('comments and string literals do not become false calls', () => {
  for (const [path, code] of Object.entries({
    'app.ts': "import {save} from './api'; // save()\\n const label='save()'",
    'report.py': 'from .api import save\n# save()\nvalue = "save()"',
    'Cart.java': 'import static store.Api.save; class Cart { String x = "save()"; /* save() */ }',
    'Cart.cs': 'using static Store.Api; class Cart { string x="save()"; /* save() */ }',
    'app.go': 'package main\nimport "shop/api"\n// api.save()\nvar x = "api.save()"',
    'main.rs': 'use api::save; // save()\nlet x="save()";',
  })) {
    const index = analyzeSource(code, path)
    assert.equal(linkAt(index.links, code.lastIndexOf('save()') + 1), undefined, path)
  }
})

test('an unexported JS name is never resolved as a public symbol', async () => {
  const { results } = await lookup('main.js', "import {secret} from './lib'; |>secret()", {
    'lib.js': 'function secret() {}',
  })
  assert.deepEqual(results, [])
})

test('a shadowing function parameter blocks an import in its own scope', () => {
  for (const [path, content] of Object.entries({
    'app.ts': "import {save} from './store'; function local(save:Function){save()} save()",
    'app.py': 'from store import save\ndef local(save):\n save()\nsave()',
  })) {
    const index = analyzeSource(content, path)
    assert.equal(linkAt(index.links, content.indexOf('save()') + 1), undefined)
    assert.ok(linkAt(index.links, content.lastIndexOf('save()') + 1))
  }
})

test('cyclic re-exports terminate and duplicate reads stay bounded', async () => {
  const { results, reads } = await lookup('main.ts', "import {save} from './first'; |>save()", {
    'first.ts': "export * from './second'",
    'second.ts': "export * from './first'",
  })
  assert.deepEqual(results, [])
  assert.deepEqual(reads, ['first.ts', 'second.ts'])
})

test('a class in the wrong package is ignored', async () => {
  const { results } = await lookup(
    'Main.java',
    'import pricing.Cart; class Main { int x = Cart.|>total(); }',
    { 'pricing/Cart.java': 'package other; public class Cart { public static int total(){return 1;} }' },
  )
  assert.deepEqual(results, [])
})

test('overloaded Java methods retain all matching destinations', async () => {
  const { results } = await lookup(
    'Main.java',
    'import pricing.Cart; class Main { int x = Cart.|>total(); }',
    {
      'pricing/Cart.java':
        'package pricing; public class Cart { public static int total(){return 1;} public static int total(int n){return n;} }',
    },
  )
  assert.equal(results.length, 2)
  assert.ok(results[0]!.definition.from !== results[1]!.definition.from)
})

test('navigating into an unsaved TS module uses the active buffer', async () => {
  const original = source('src/pricing.ts', 'export function total(){}')
  const current = source('src/cart.ts', "import {total} from './pricing'; total()")
  const [hit] = await resolveDefinition(current.index.links.at(-1)!.target, {
    current,
    original,
    read: async () => assert.fail('disk read'),
    analyze: async () => assert.fail('parse'),
  })
  assert.equal(hit?.file, original)
})
jump(
  'An exact path alias takes precedence over a wildcard matching an existing file',
  'src/client.ts',
  "import {sum} from '@shop/bill'; |>sum(1)",
  {
    'tsconfig.json': '{"compilerOptions":{"paths":{"@shop/*":["src/*"],"@shop/bill":["src/invoice"]}}}',
    'src/bill.ts': 'export const sum = (n:number) => n',
    'src/invoice.ts': 'export function sum(n:number){return n}',
  },
  'src/invoice.ts',
  'sum',
)
jump(
  'A Vue app can keep its aliases in a referenced project',
  'src/client.vue',
  '<script setup lang="ts">import {sum} from "@domain/bill"</script><template>{{ |>sum(1) }}</template>',
  {
    'tsconfig.json': '{"files":[],"references":[{"path":"./tsconfig.app.json"}]}',
    'tsconfig.app.json': '{"compilerOptions":{"paths":{"@domain/*":["./src/domain/*"]}}}',
    'src/domain/bill.ts': 'export function sum(n:number){return n}',
  },
  'src/domain/bill.ts',
  'sum',
)
jump(
  'Local tsconfig base paths stay relative to the file declaring them',
  'frontend/src/client.ts',
  "import {sum} from '@shop/bill'; |>sum(1)",
  {
    'frontend/tsconfig.json': '{"extends":"../configs/base"}',
    'configs/base.json': '{"compilerOptions":{"baseUrl":"../packages","paths":{"@shop/*":["shared/*"]}}}',
    'packages/shared/bill.ts': 'export const sum = (n:number) => n',
  },
  'packages/shared/bill.ts',
  'sum',
)
jump(
  'Source wins over a generated JS sibling in NodeNext TypeScript',
  'src/client.ts',
  "import {sum} from './bill.js'; |>sum(1)",
  {
    'src/bill.js': 'export const sum = (n) => n',
    'src/bill.ts': 'export const sum = (n:number) => n',
  },
  'src/bill.ts',
  'sum',
)
jump(
  'TypeScript declaration-only packages',
  'src/client.ts',
  "import {sum} from './bill'; |>sum(1)",
  {
    'src/bill.d.ts': 'export declare function sum(n:number):number',
  },
  'src/bill.d.ts',
  'sum',
)
test('Cyclic tsconfig inheritance and references cannot leave the project', async () => {
  const { results, reads } = await lookup('src/client.ts', "import {sum} from 'billing'; |>sum(1)", {
    'tsconfig.json':
      '{"extends":"./configs/base","references":[{"path":"../other.json"},{"path":"https://host/c.json"}]}',
    'configs/base.json': '{"extends":"../tsconfig.json"}',
  })
  assert.deepEqual(results, [])
  assert.deepEqual(reads, ['src/tsconfig.json', 'src/jsconfig.json', 'tsconfig.json', 'configs/base.json'])
})
