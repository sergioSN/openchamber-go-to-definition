# Optional language servers

<a name="servidores-de-lenguaje-opcionales"></a>

[Español](lsp.es.md) · [User guide](../README.md) · [Build and test](development.md)

Start with the Git installation or the [standard ZIP](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/015163e0dd547ee570132ae14f99912cc8721178/v1.1.1/openchamber-go-to-definition.zip). Both can follow imports and method calls when the source provides enough type information.

A language server can help when a type is inferred. For example, given `const cart = load()` followed by `cart.checkout()`, the TypeScript server can inspect the return type of `load` to find the class that declares `checkout`. The optional edition asks the server for a definition over the Language Server Protocol (LSP). It falls back to local analysis if the request fails or returns no usable result.

<a name="configuración"></a>

## Setup

1. Install the [server for your language](#server-commands) on the machine **running OpenChamber**. If your browser connects to a remote host, the executable must be on the `PATH` of the OpenChamber process there.
2. Download [`openchamber-go-to-definition-lsp.zip`](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/015163e0dd547ee570132ae14f99912cc8721178/v1.1.1/openchamber-go-to-definition-lsp.zip). If you have the standard edition, save your work and remove that edition first. Both use the ID `go-to-definition`.
3. In **Settings → Extensions → Add extension**, choose the ZIP and review the file and service permissions. Only the LSP ZIP includes a service.
4. Open a file in **Files → Preview** and click **LSP**. Check the project path and choose **Enable LSP** if you trust the project and server. The first lookup starts the language server.
5. Click a reference or press **F12**. For a single match, the status shows the server name or **Local analysis**. Click **LSP** again to stop sending requests from this editor. Each editor starts with LSP off.

## Server commands

The extension uses fixed commands over standard input and output on the OpenChamber host. Install only the servers you need, outside the project. Each has its own license and runtime requirements.

| Language | Host command | Tested coverage |
| --- | --- | --- |
| JavaScript, TypeScript, JSX and TSX | `typescript-language-server --stdio` | Real TypeScript server, including the OpenChamber Web UI |
| Python | `pyright-langserver --stdio` | Real server through the local service |
| PHP | `intelephense --stdio` | Local analysis and fallback when the server is missing |
| Vue | `vue-language-server --stdio` | Local analysis. Hybrid mode may require extra TypeScript integration |
| Java | `jdtls` | Local analysis |
| C# | `csharp-ls` | Local analysis |
| Go | `gopls` | Local analysis |
| Rust | `rust-analyzer` | Local analysis |

Where coverage is limited to local analysis, the command is configured but compatibility depends on your server version and setup. OpenChamber must be able to start the executable directly without a shell. On Windows the service looks for `.exe` files. A `.cmd` wrapper alone will not work. The integration tests ran on Linux.

<a name="ejemplo-para-typescript-y-python"></a>

### TypeScript and Python example

On Linux or macOS with Node.js 24.14 or later and pnpm 12.30.1, install both servers under your home directory. This leaves the open project untouched.

```sh
tools="$HOME/.local/share/oc-language-servers"
mkdir -p "$tools"
pnpm --dir "$tools" add --ignore-workspace --ignore-scripts --save-exact typescript@5.9.3 typescript-language-server@6.1.0 pyright@1.1.414
export PATH="$tools/node_modules/.bin:$PATH"
command -v typescript-language-server
command -v pyright-langserver
```

Start or restart OpenChamber from this shell. If you run it as a service, set the same `PATH` in the service environment.

<a name="permisos-y-privacidad"></a>

## Permissions and privacy

**Use this edition only with projects and servers you trust.** An [OpenChamber service](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md) runs with the host account's permissions. The command list describes what the extension starts. Language servers can read other files, index a project, access the network or run build tools depending on their configuration.

- The editor sends the project root, file path, visible text and cursor position to the local service. When you follow a link from a read-only view and both files use the same server, the request also includes the original document so that unsaved edits count.
- The service listens on `127.0.0.1` and requires the OpenChamber token. It checks the real paths of inputs and results, discards destinations outside the project and keeps the token out of language server processes. It excludes project directories from `PATH`. Imports cannot select an executable.
- The extension requests `textDocument/definition` and refuses server requests to edit files. It does not install servers or accept project commands. The service keeps documents in memory.
- A service maintains up to two sessions, keyed by project and executable. After 14 seconds a lookup falls back to local analysis. Language servers shut down after 60 seconds of inactivity. Disabling LSP stops further requests from that editor.
- To switch back, save your work, remove the LSP edition and [install the standard edition from Git or ZIP](../README.md#install).
