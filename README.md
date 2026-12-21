# Instaladores de Go to Definition para OpenChamber

[Código fuente e instrucciones](https://github.com/sergioSN/openchamber-go-to-definition/tree/main) · [Versiones](https://github.com/sergioSN/openchamber-go-to-definition/releases)

La rama `downloads` contiene los ZIP listos para instalar en **Configuración → Extensiones → Añadir extensión**. Para instalar por Git, usa la URL del repositorio con su rama predeterminada `main`.

## v1.1.0

- [ZIP estándar](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/refs/heads/downloads/v1.1.0/openchamber-go-to-definition.zip). Funciona con el permiso de archivos.
- [ZIP opcional con LSP](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/refs/heads/downloads/v1.1.0/openchamber-go-to-definition-lsp.zip). Ejecuta servidores de lenguaje locales en proyectos de confianza. [Configuración](https://github.com/sergioSN/openchamber-go-to-definition/blob/main/docs/lsp.md).
- [Sumas de verificación](v1.1.0/SHA256SUMS). Descarga los tres archivos en la misma carpeta y ejecuta `sha256sum -c SHA256SUMS` en Linux.

Elige una sola variante. Ambos paquetes se generan mediante `npm ci` y `npm run bundle` desde el [código de la versión](https://github.com/sergioSN/openchamber-go-to-definition/tree/v1.1.0).
