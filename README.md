# Go to Definition for OpenChamber

<a name="go-to-definition-para-openchamber"></a>

[Español](README.es.md) · [Download ZIP](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/015163e0dd547ee570132ae14f99912cc8721178/v1.1.1/openchamber-go-to-definition.zip) · [Examples](examples) · [Build and test](docs/development.md)

Click `total` in `$this->pricing->total($items)`. The editor follows the PHP `use` statement, opens `Pricing.php` and highlights the line that declares `Pricing::total()`. Follow another call and use **Alt + ←** to get back to the same position, with your edits and undo history intact.

| Call in `Checkout.php` | Declaration in `Pricing.php` |
| --- | --- |
| ![Hovering over total on line 18](docs/images/en/call.png) | ![The declaration on line 13 is highlighted](docs/images/en/definition.png) |

<a name="instalar"></a>

## Install

1. Open **Settings → Extensions → Add extension** in OpenChamber 2.11.0 or later.
2. Paste the Git URL below or choose the [standard ZIP](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/015163e0dd547ee570132ae14f99912cc8721178/v1.1.1/openchamber-go-to-definition.zip).
3. Choose **Add** and allow access to project files. Use the folder setting to limit the extension to selected projects.
4. Open a supported file from **Files**. Select the eye icon for **Preview** if the built-in source editor is showing. Look for the **Go to Definition** toolbar. Settings may list the extension as having no panel.

```text
https://github.com/sergioSN/openchamber-go-to-definition.git
```

The repository and the standard ZIP include the compiled editor. The standard edition works without a development toolchain, AI model or language server. It follows the host theme and has English and Spanish labels.

**Updating to 1.1.1.** Save your edits first. For Git installations, check for updates under **Settings → Extensions**. For a ZIP installation, replace the previous edition with the matching 1.1.1 ZIP. Reopen the file in Preview after updating.

**Blank preview in OpenChamber Web?** Toggle the eye icon off to check the native source, then back on to reload the preview. If you have unsaved edits, make a copy before closing the tab or refreshing the browser. If the toolbar still does not appear, check that the extension is enabled for this project under **Settings → Extensions**.

<a name="lenguajes-y-ejemplos"></a>

## Coverage

Local analysis uses imports, visible types and project files to find definitions. Select a language below to see a call you can try.

| Language | File extensions | Examples of local navigation |
| --- | --- | --- |
| [PHP](examples/shop/src/Controller/Checkout.php#L18) | `.php` | `use`, `use function`, aliases, typed properties, constructor injection, traits, inheritance and Composer |
| [JavaScript](examples/languages/calls/summary.js#L3) and [TypeScript](examples/languages/calls/receipt.ts#L4) | `.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts` | ESM imports and re-exports, CommonJS, objects, classes, local `tsconfig` and `jsconfig` paths |
| React with [JSX](examples/languages/calls/Cart.jsx#L4) or [TSX](examples/languages/calls/Cart.tsx#L4) | `.jsx`, `.tsx` | Imported components and handlers in JSX expressions |
| [Vue](examples/languages/calls/Receipt.vue#L6) | `.vue` | Components, template expressions, event handlers and `script setup` imports |
| [Python](examples/languages/calls/receipt.py#L5) | `.py`, `.pyi` | Absolute and relative imports, package initializers, aliases and methods |
| [Java](examples/languages/calls/Receipt.java#L7) | `.java` | Packages, static imports, methods and typed fields |
| [C#](examples/languages/calls/Receipt.cs#L7) | `.cs` | Namespaces, `using`, aliases, `using static` and methods |
| [Go](examples/languages/calls/receipt.go#L6) | `.go` | Project packages from `go.mod`, functions and receiver methods |
| [Rust](examples/languages/calls/main.rs#L5) | `.rs` | `use`, `mod`, aliases, `crate`, `super` and `impl` methods |

Static analysis cannot always infer runtime types, magic methods, dynamic names or external dependencies. When the editor finds multiple declarations it offers a choice of locations.

<a name="prueba-dos-recorridos"></a>

## Try it

- **PHP.** Open [`examples/shop`](examples/shop) as a project. Click `total` on [line 18 of `Checkout.php`](examples/shop/src/Controller/Checkout.php#L18) to go to [`Pricing.php` line 13](examples/shop/src/Service/Pricing.php#L13). Follow `Discount::apply` to [`Discount.php` line 9](examples/shop/src/Support/Discount.php#L9). Return to the original file and click `formatPrice`. Its `use function` alias leads to [`money.php` line 7](examples/shop/src/Support/money.php#L7).
- **Vue → TypeScript → JavaScript.** Open [`examples/languages`](examples/languages). Click `calculate` in the template of [`Receipt.vue`](examples/languages/calls/Receipt.vue#L6), then `subtotal` in [`price.ts`](examples/languages/pricing/price.ts#L4). You will land in [`amount.js`](examples/languages/pricing/amount.js#L1).

| Vue template | TypeScript function |
| --- | --- |
| ![Hovering over calculate in Vue](docs/images/en/vue-call.png) | ![The definition in price.ts](docs/images/en/vue-definition.png) |

### PHP libraries installed with Composer

In a Symfony Console command, click `InputInterface` in `run(InputInterface $input)` to open `vendor/symfony/console/Input/InputInterface.php`. Click `getOption` in `$input->getOption('format')` to jump to the method on that interface. Calls such as `$this->addOption(...)` also follow an inherited method to `Command.php`.

Open the project that contains `composer.json`. OpenChamber needs read access to the installed PHP source within that project. You can keep `vendor/` in `.gitignore`. If dependencies exist only inside a container, share the dependency directory with the environment running OpenChamber or run OpenChamber in that environment. A lockfile can locate a library but cannot supply its code. The extension never downloads packages.

If the file tree hides dependencies, try this read-only check in a terminal at the project root on the OpenChamber host. Adjust `vendor` if you use a custom Composer directory.

```sh
test -r vendor/symfony/console/Input/InputInterface.php && echo "Readable" || echo "Missing or unreadable"
```

<a name="controles-y-guardado"></a>

## Editing and shortcuts

| Action | How to do it |
| --- | --- |
| Go to a definition | Click a symbol, **Ctrl / ⌘ + click** or press **F12** |
| Use ordinary clicks for editing | Turn off the pointer button in the toolbar |
| Go back or forward | Toolbar arrows or **Alt + ← / →** |
| Return to the original file | Arrow with a vertical bar |
| Copy the path of a definition | Click the path in the toolbar |
| Search the visible file | Magnifying glass or **Ctrl / ⌘ + F** |
| Cancel a lookup or close the list of matches | **Esc** |

The editor remembers your click and line wrapping preferences on this device when supported.

**Only the file opened from the tree is editable.** OpenChamber owns its tab, manual save, autosave and line endings. If you save while viewing a definition, OpenChamber gets the original buffer. Other files appear in full as read-only views. To edit a destination file, open it from **Files**. The [file editor API](https://github.com/openchamber/openchamber/blob/main/packages/sdk/API.md#file-editors) in SDK 2.11.1 cannot intercept clicks in the native source editor or open a native tab at a path and line.

<a name="variante-opcional-con-lsp"></a>

## Optional language servers

For additional type inference, install the [LSP ZIP](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/015163e0dd547ee570132ae14f99912cc8721178/v1.1.1/openchamber-go-to-definition-lsp.zip). Both editions have the same ID. Install only one at a time.

The LSP package needs the service permission and a language server on the machine running OpenChamber. The **LSP** button starts off in every editor. Enable it only for projects and servers you trust. Language servers run with your user permissions and may execute project tools. The extension falls back to local analysis when the server is unavailable or has no result. See the [list of commands and configuration guide](docs/lsp.md). Only the TypeScript and Python servers have been verified end to end with real language processes.

<a name="privacidad-y-límites"></a>

## Permissions and limits

The `files` permission combines project read and write access. The standard edition uses `stat`, `listDir` and `readFile` for lookups and never directly writes files, executes project code or sends source code to external services. Files over 2 million characters are outside the analysis limit. See [development notes](docs/development.md) for lookup bounds and how to reproduce the integration test.

Tested with OpenChamber Web 2.11.1 in Chromium on Linux. OpenChamber for VS Code does not load file editor extensions.

[MIT license](LICENSE) · [Third-party notices](NOTICE)
