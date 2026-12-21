# Go to Definition installers

[Source and setup](https://github.com/sergioSN/openchamber-go-to-definition/tree/main) · [Release notes](https://github.com/sergioSN/openchamber-go-to-definition/releases) · [Español](#instaladores-en-español)

Choose **one** ZIP and install it in **Settings → Extensions → Add extension**. The standard edition only requests project file access. The optional [LSP edition](https://github.com/sergioSN/openchamber-go-to-definition/blob/main/docs/lsp.md) can launch local language servers in trusted projects. For Git installation use the default `main` branch.

| Version | Standard | With LSP | Checksums |
| --- | --- | --- | --- |
| [1.1.1](https://github.com/sergioSN/openchamber-go-to-definition/tree/v1.1.1) | [ZIP](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/refs/heads/downloads/v1.1.1/openchamber-go-to-definition.zip) | [LSP ZIP](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/refs/heads/downloads/v1.1.1/openchamber-go-to-definition-lsp.zip) | [SHA256SUMS](v1.1.1/SHA256SUMS) |
| [1.1.0](https://github.com/sergioSN/openchamber-go-to-definition/tree/v1.1.0) | [ZIP](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/refs/heads/downloads/v1.1.0/openchamber-go-to-definition.zip) | [LSP ZIP](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/refs/heads/downloads/v1.1.0/openchamber-go-to-definition-lsp.zip) | [SHA256SUMS](v1.1.0/SHA256SUMS) |

To verify a release on Linux, put both archives and their `SHA256SUMS` in the same directory and run `sha256sum -c SHA256SUMS`. The packages are built from the corresponding source tag using `npm ci` and `npm run bundle`.

## Instaladores en español

Elige **una sola variante** de la tabla e instálala en **Configuración → Extensiones → Añadir extensión**. La estándar solo pide acceso a los archivos del proyecto. La [variante con LSP](https://github.com/sergioSN/openchamber-go-to-definition/blob/main/docs/lsp.es.md) permite ejecutar servidores de lenguaje locales en proyectos de confianza. Si instalas por Git, usa la rama predeterminada `main`.

Para comprobar una versión en Linux, guarda ambos ZIP y su archivo `SHA256SUMS` en la misma carpeta y ejecuta `sha256sum -c SHA256SUMS`. Los paquetes se generan desde la etiqueta de código correspondiente con `npm ci` y `npm run bundle`.
