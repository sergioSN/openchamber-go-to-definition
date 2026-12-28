# Development and testing

<a name="desarrollo-y-pruebas"></a>

[Español](development.es.md) · [User guide](../README.md) · [Examples](../examples) · [Optional language servers](lsp.md)

<a name="desarrollo-con-codex-y-opencode"></a>

## Working with Codex and OpenCode

The project uses [ai-de-harness](https://github.com/sergioSN/opencode-harness) to develop and review changes. You can install and run the extension without the harness. [`.harness-lock.json`](../.harness-lock.json) pins its repository and full commit. [`AGENTS.md`](../AGENTS.md) links to the startup guide for that revision and describes the editor rules.

Prepare the profile using the startup guide. Set `HARNESS_CHECKOUT` to a reviewed checkout of the harness at the pinned commit, including its Git objects. From the extension root, verify your Codex profile before editing.

```sh
python3 "$HARNESS_CHECKOUT/scripts/install-codex.py" --project "$PWD" --verify
python3 "$HARNESS_CHECKOUT/scripts/harness.py" doctor --project "$PWD" --require node --require pnpm
```

For an OpenCode profile, run the following check.

```sh
python3 "$HARNESS_CHECKOUT/scripts/harness.py" doctor --project "$PWD" --client opencode --require node --require pnpm
```

For an isolated profile, add `--home "$PROFILE"` to each command. Set `PROFILE` to the directory containing `.codex/` and `.agents/` or `.config/opencode/`. These checks read files on disk. Also check which agents and skills your session exposes and read the rules listed at startup.

<a name="compilar"></a>

## Build

Use Node.js 24.14 or later and pnpm 12.30.1. With Corepack, run `corepack enable pnpm` once to use the version pinned in `package.json`. From the repository root, run the following commands.

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm run bundle
```

The last command builds both editions. Install a ZIP or its unpacked directory through **Settings → Extensions**. Git installation uses the compiled standard edition tracked here. When you change the editor, include the regenerated `editor/main.js` and `NOTICE` in the same commit.

| ZIP | Directory | Permissions |
| --- | --- | --- |
| `dist/openchamber-go-to-definition.zip` | `dist/extension/` | `files` |
| `dist/openchamber-go-to-definition-lsp.zip` | `dist/lsp/` | `files` and `service` for the executables in [`src/lsp/protocol.ts`](../src/lsp/protocol.ts) |

The build also creates `dist/SHA256SUMS`. To verify the published ZIPs on Linux, download both archives and their matching [`SHA256SUMS`](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/015163e0dd547ee570132ae14f99912cc8721178/v1.1.1/SHA256SUMS) into one directory and run `sha256sum -c SHA256SUMS` there. A build from `main` may differ from the latest release. Download links point to a specific commit on the [`downloads` branch](https://github.com/sergioSN/openchamber-go-to-definition/tree/downloads) so you can retrieve the same files later.

| Command | What it does |
| --- | --- |
| `pnpm run build` | Bundles the editor, analyzer and optional service, tests the compiled worker without Node globals and generates license notices. |
| `pnpm run check` | Checks types and runs the official SDK package validator. |
| `pnpm test` | Builds, validates and tests navigation, path resolution, cancellation and saving. |
| `pnpm run bundle` | Runs the tests, validates both editions with the SDK and checks each extracted ZIP against the original files. |
| `pnpm run test:lsp` | Tests the protocol and definition requests with two separately installed language servers. |
| `pnpm run test:web` | Builds both ZIPs and installs one in a disposable OpenChamber Web instance. |
| `pnpm run format` | Formats the source using Prettier. |

<a name="probar-en-openchamber-web"></a>

## Test in OpenChamber Web

The browser test uses Chrome or Chromium, Playwright and OpenChamber Web 2.11.1. Install the optional test host separately to keep the project's development dependencies small.

```sh
mkdir -p dist/host
pnpm --dir dist/host add --ignore-workspace --ignore-scripts --save-exact @openchamber/web@2.11.1
pnpm run test:web
```

The test creates a temporary profile and copies `examples/shop` and `examples/languages` into a disposable project. It installs the ZIP through the UI and opens files from the tree. It checks navigation in each language, mouse and keyboard history, manual saves and undo on disk, multiple matches, off-screen declarations and the transfer of unsaved changes to and from the native source view. It closes the browser and server and removes the temporary project on exit.

The test has run on Linux with Chromium in English and Spanish. Use these environment variables to adjust it.

| Variable | Purpose |
| --- | --- |
| `CHROME_BIN` | Path to Chrome or Chromium if automatic detection fails. |
| `OPENCHAMBER_BIN` | Path to an existing OpenChamber Web executable. |
| `OPENCHAMBER_TEST_ROOT` | Existing parent directory for the temporary profile. Choose a location outside Git-ignored directories so the file tree shows the fixtures. |
| `TEST_LOCALE=en` | Exercise the English interface, including off-screen declarations. The default is Spanish. |
| `SCREENSHOTS=1` | Refresh the PHP and Vue screenshots in `docs/images/` for Spanish or `docs/images/en/` for English. |
| `EXTENSION_SOURCE` | Path to a ZIP or directory, or a Git URL, to test another trusted installation source. |
| `TEST_LSP=1` | Install the service edition, check that LSP starts off and resolve a method with the TypeScript server. |
| `TEST_MISSING_LSP=1` | With LSP tests and no `intelephense` on `PATH`, check fallback when the PHP server is missing. |

If a check fails with the browser open, inspect `dist/web-failure.png`. Keep this screenshot out of the package.

<a name="ejecutar-las-pruebas-con-lsp"></a>

### Run the language server tests

Install the [TypeScript and Python servers](lsp.md#typescript-and-python-example) and check that their executables are on your shell's `PATH`. On Linux or macOS, run these commands.

```sh
pnpm run test:lsp
TEST_LSP=1 pnpm run test:web
```

The first test starts the service on `127.0.0.1` with a random token. It checks authentication and paths, queries both real servers, moves the call and definition in unsaved buffers and checks disk positions after closing the documents. The second test exercises the OpenChamber Web proxy, trust dialog and exact method selection. Both use isolated test data.

<a name="cómo-se-resuelve-un-salto"></a>

## How a lookup works

1. The SDK delivers the document to `src/main.ts`. CodeMirror keeps the original text, selection and undo history. The editor reports pending changes and handles save and view requests through `src/draft.ts`.
2. For PHP, `src/php.ts` walks the `php-parser` syntax tree in a local worker. `src/names.ts` tracks class, function and constant aliases separately in each namespace. The index stores ranges, declarations and references with possible types.
3. For other languages, `src/navigation/analyze.ts` selects a parser. `src/navigation/indexer.ts` indexes imports, exports, declarations and references. Scope lets the resolver distinguish a parameter from an import with the same name.
4. On a click, `src/resolve.ts` checks known documents first. Unsaved text in the original file takes priority over disk contents. If more files are needed, `src/composer.ts` and `src/navigation/paths.ts` suggest language-specific paths. The resolver confirms the declaration in a candidate file before navigating.
5. For PHP members, the search checks the class, its traits and its parents. Chained calls use the preceding property type or method return type. Multiple matches appear in a list with paths and line numbers.
6. When LSP is enabled, the language server gets the first attempt. The client accepts UTF-16 locations and requests file contents within the project through the SDK. It falls back to local analysis when no valid results remain.
7. Each jump records the selection and scroll position. Other files appear as read-only copies. SDK 2.11.1 binds the editor to the file opened from the tree. Saving always sends the original document.

<a name="límites-y-privacidad"></a>

## Limits and privacy

- The analyzer accepts up to 2,000,000 characters per file. The worker restarts after five seconds and waits 180 ms after an edit before analyzing the document again.
- Each jump allows up to 72 distinct read paths, 4,000,000 characters read in total and 120 resolution steps. History keeps up to 30 positions in each direction with a separate limit for view text.
- The resolver looks for the nearest valid `composer.json`, checking up to ten parent directories plus the project root. It supports `autoload`, `autoload-dev` and `config.vendor-dir`. For dependency classes it tries `vendor/composer/autoload_psr4.php`, `vendor/composer/installed.json`, `vendor/composer/autoload_classmap.php` and then `composer.lock` (including development packages). Generated PHP maps are read as text. Only single-line literal paths based on `$vendorDir` and `$baseDir` are recognized. An optional index larger than the host's 2,000,000-byte limit is skipped.
- JavaScript and TypeScript lookups check extensions, index files and local aliases. The resolver follows up to six related JSON configs including local `tsconfig` references and extensions. In Go it checks up to 32 files per package, excluding `_test.go`. Local analysis approximates each language's build process.
- For an imported PHP function or constant without a direct match, the resolver may inspect up to 24 PHP files in at most three PSR-4 namespace directories. It avoids a project-wide scan. Simple `classmap` entries can point to individual files or directories with one class per file.
- The SDK receives only project-relative paths. The resolver rejects absolute paths, `..` segments, paths under `.git` and URL schemes. The host controls permissions and symlinks. Changing projects or starting a new lookup cancels the previous search.
- JSON metadata and Composer indexes stay in memory for up to ten seconds before revalidation. To refresh a definition changed on disk, return to the original file and jump again. Only the direct-click and wrapping switches persist in device preferences.
- Inferred types are approximate. The standard edition never runs PHP, Composer, service configuration or project code. The optional service can start processes with the host account's permissions. See [LSP permissions and privacy](lsp.md#permissions-and-privacy).

See the [SDK file editor contract](https://github.com/openchamber/openchamber/blob/main/packages/sdk/API.md#file-editors) for `onFileOpen`, `onFileSnapshot` and `onFileSaved`.
