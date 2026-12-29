# Go to Definition para OpenChamber

Usa **ai-de-harness** en la revisión de [`.harness-lock.json`](.harness-lock.json).
En Codex Cloud sigue la [comprobación explícita de arranque](https://github.com/sergioSN/opencode-harness/blob/e429e65ebe581e1d195b3e046e2c8f3256326ac9/docs/codex.md#inicio-explícito-de-cada-tarea-en-codex-cloud).
Antes de editar, verifica el perfil y lee las reglas comunes y este archivo.
Para cambios sustanciales, lee también `ship-change` y sus referencias.

## Reglas del editor

- Solo se guarda el archivo abierto desde el árbol. Los destinos externos son de solo lectura. Conserva los cambios sin guardar, la selección y el historial de deshacer al navegar.
- Limita las búsquedas al proyecto. La instalación por Git y el ZIP estándar solo piden `files`. Mantén el servicio de lenguaje en el ZIP opcional, con confirmación por editor y análisis local si el servidor falla.
- Usa proyectos de ejemplo o temporales en las pruebas. No incluyas código privado, perfiles, credenciales ni capturas de proyectos reales.

## Comprobaciones

- Consulta [Desarrollo y pruebas](docs/development.md) y [`package.json`](package.json). Con Node.js 24.14 o posterior y pnpm 12.30.1, instala las dependencias con `pnpm install --frozen-lockfile` y ejecuta `pnpm run lint` y `pnpm run bundle`. El segundo comando incluye los tipos, las pruebas y la validación del SDK de ambos ZIP.
- Si cambia la navegación, el guardado o la instalación, ejecuta `pnpm run test:web`. Para cambios del servicio, añade `pnpm run test:lsp` y `TEST_LSP=1 pnpm run test:web` con los [servidores de prueba](docs/lsp.es.md#ejemplo-para-typescript-y-python).
- Edita el código en `src/`. Regenera `editor/main.js` y `NOTICE` con la compilación e incluye sus cambios para que la instalación por Git funcione. Actualiza la documentación afectada. Publica versiones solo con autorización.
