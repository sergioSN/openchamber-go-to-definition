# Desarrollo y pruebas

[Guía de uso](../README.es.md) · [English](development.md) · [Ejemplos](../examples) · [LSP opcional](lsp.es.md)

## Desarrollo con Codex y OpenCode

El proyecto usa [ai-de-harness](https://github.com/sergioSN/opencode-harness) para desarrollar y revisar cambios. El complemento funciona sin instalar el arnés. [`.harness-lock.json`](../.harness-lock.json) fija el repositorio y el commit completo. [`AGENTS.md`](../AGENTS.md) enlaza la guía de arranque de esa revisión y recoge las reglas del editor.

Prepara el perfil según la guía de arranque. Usa `HARNESS_CHECKOUT` para indicar la ruta a una copia revisada del arnés, con sus objetos Git y en el commit fijado. Desde la raíz de la extensión, comprueba el perfil de Codex antes de editar.

```sh
python3 "$HARNESS_CHECKOUT/scripts/install-codex.py" --project "$PWD" --verify
python3 "$HARNESS_CHECKOUT/scripts/harness.py" doctor --project "$PWD" --require node --require pnpm
```

Para comprobar un perfil de OpenCode, usa el siguiente comando.

```sh
python3 "$HARNESS_CHECKOUT/scripts/harness.py" doctor --project "$PWD" --client opencode --require node --require pnpm
```

Si trabajas con un perfil aislado, añade `--home "$PERFIL"` a cada comando. `PERFIL` apunta a la carpeta que contiene `.codex/` y `.agents/` o `.config/opencode/`. Estas comprobaciones leen el perfil en disco. Revisa también qué agentes y guías reconoce la sesión y lee las reglas indicadas en el arranque.

## Compilar

Usa Node.js 24.14 o posterior y pnpm 12.30.1. Con Corepack, ejecuta `corepack enable pnpm` una vez para usar la versión fijada en `package.json`. Desde la raíz de la copia de trabajo, ejecuta los siguientes comandos.

```sh
pnpm install --frozen-lockfile
pnpm run lint
pnpm run bundle
```

El último comando genera dos distribuciones. Puedes instalar un ZIP o su carpeta desde **Configuración → Extensiones**. La instalación por Git usa la versión estándar, ya compilada en el repositorio. Antes de publicar un cambio en el editor, incluye en el mismo commit las versiones regeneradas de `editor/main.js` y `NOTICE`.

| ZIP | Carpeta | Permisos |
| --- | --- | --- |
| `dist/openchamber-go-to-definition.zip` | `dist/extension/` | `files` |
| `dist/openchamber-go-to-definition-lsp.zip` | `dist/lsp/` | `files` y `service` para los ejecutables de [`src/lsp/protocol.ts`](../src/lsp/protocol.ts) |

La compilación también genera `dist/SHA256SUMS`. Para verificar los ZIP publicados, descarga ambos junto al archivo [`SHA256SUMS`](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/015163e0dd547ee570132ae14f99912cc8721178/v1.1.1/SHA256SUMS) de la misma versión y ejecuta `sha256sum -c SHA256SUMS` desde esa carpeta en Linux. Si compilas desde `main`, los resultados pueden diferir de la última versión publicada. Los instaladores se distribuyen en la rama [`downloads`](https://github.com/sergioSN/openchamber-go-to-definition/tree/downloads). Los enlaces de esta versión apuntan al commit de los paquetes para que las descargas sigan siendo reproducibles.

| Comando | Qué comprueba o genera |
| --- | --- |
| `pnpm run build` | Empaqueta el editor, el analizador y el servicio opcional, prueba el worker compilado sin los globales de Node y genera los avisos de licencia. |
| `pnpm run check` | Comprueba los tipos y ejecuta el validador oficial de paquetes del SDK. |
| `pnpm test` | Compila, valida y ejecuta las pruebas de navegación, resolución de rutas, cancelación y guardado. |
| `pnpm run bundle` | Ejecuta las pruebas, valida las dos distribuciones con el SDK y compara los contenidos descomprimidos con los archivos originales. |
| `pnpm run test:lsp` | Prueba el protocolo y las definiciones con dos servidores de lenguaje reales instalados aparte. |
| `pnpm run test:web` | Genera los paquetes e instala uno en una instancia desechable de OpenChamber Web. |
| `pnpm run format` | Aplica el formato de Prettier al código fuente. |

## Probar en OpenChamber Web

La prueba completa usa Chrome o Chromium, Playwright y el servidor de OpenChamber Web 2.11.1. El servidor de prueba es opcional y se instala por separado para mantener pequeñas las dependencias de desarrollo.

```sh
mkdir -p dist/host
pnpm --dir dist/host add --ignore-workspace --ignore-scripts --save-exact @openchamber/web@2.11.1
pnpm run test:web
```

La prueba crea un directorio temporal con su propio perfil y copias de `examples/shop` y `examples/languages`. Instala el ZIP desde la interfaz y abre los archivos desde el árbol. Comprueba los saltos en todos los lenguajes y el historial mediante clics y teclado. Verifica en disco tanto el guardado manual como la acción de deshacer. Prueba también el selector de destinos, una declaración fuera de la pantalla y el intercambio de cambios sin guardar con la vista de código nativa. Al terminar cierra el navegador y el servidor y retira el directorio temporal.

El flujo se ha probado en Linux, en inglés y en español con Chromium. Para adaptar el entorno puedes definir estas variables antes de ejecutar la prueba.

| Variable | Uso |
| --- | --- |
| `CHROME_BIN` | Ruta al ejecutable de Chrome o Chromium si no se encuentra automáticamente. |
| `OPENCHAMBER_BIN` | Ruta a un ejecutable de OpenChamber Web ya instalado. |
| `OPENCHAMBER_TEST_ROOT` | Directorio existente en el que crear el perfil temporal. Usa una ubicación fuera de las carpetas ignoradas por Git para que el árbol muestre el proyecto. |
| `TEST_LOCALE=en` | Prueba la interfaz en inglés, incluido el salto a una línea fuera de la pantalla. Por defecto se usa español. |
| `SCREENSHOTS=1` | Actualiza las capturas de PHP y Vue en `docs/images/` para español o `docs/images/en/` para inglés. |
| `EXTENSION_SOURCE` | Ruta de un ZIP, carpeta o URL Git para probar la instalación desde otra fuente de confianza. |
| `TEST_LSP=1` | Instala el ZIP con servicio, verifica que esté inactivo por defecto y localiza un método con el servidor de TypeScript. |
| `TEST_MISSING_LSP=1` | Si no hay `intelephense` en el `PATH`, comprueba la recuperación cuando falta el servidor de PHP. Úsalo con las pruebas LSP. |

Si falla una comprobación con el navegador abierto, revisa `dist/web-failure.png`. No incluyas esa captura en el paquete.

### Ejecutar las pruebas con LSP

Instala los servidores de TypeScript y Python según la [guía de configuración](lsp.es.md#ejemplo-para-typescript-y-python). Comprueba que sus ejecutables estén en el `PATH` de la sesión. En Linux o macOS ejecuta lo siguiente.

```sh
pnpm run test:lsp
TEST_LSP=1 pnpm run test:web
```

La primera prueba inicia el servicio en `127.0.0.1` con un token aleatorio. Verifica la autenticación y las rutas, consulta dos servidores reales, desplaza la llamada y la definición sin guardar, y vuelve a comprobar la posición del archivo en disco tras cerrar los documentos. La segunda prueba verifica el proxy de OpenChamber Web, el diálogo de confianza y la selección exacta del método. Ninguna usa un perfil personal.

## Cómo se resuelve un salto

1. El SDK entrega el documento a `src/main.ts`. CodeMirror conserva el texto, la selección y el historial de deshacer del archivo de origen. El editor envía a OpenChamber el estado de cambios y responde a las solicitudes de guardado y de cambio de vista mediante `src/draft.ts`.
2. `src/php.ts` recorre el árbol de sintaxis de `php-parser` en un worker local. `src/names.ts` mantiene los alias de cada espacio de nombres para clases, funciones y constantes por separado. El índice contiene rangos de texto, declaraciones y referencias con tipos posibles.
3. En los demás lenguajes, `src/navigation/analyze.ts` selecciona el analizador de sintaxis correspondiente. `src/navigation/indexer.ts` crea un índice de importaciones, exportaciones, declaraciones y referencias. El ámbito de cada variable permite diferenciar, por ejemplo, un parámetro de una importación con el mismo nombre.
4. Al pulsar una referencia, `src/resolve.ts` comprueba primero los documentos que ya conoce. El contenido sin guardar del original tiene prioridad sobre la versión en disco. Si necesita otros archivos, `src/composer.ts` y `src/navigation/paths.ts` proponen rutas según el lenguaje. Antes de navegar, el resolutor busca la declaración en el archivo candidato.
5. Si el destino es un miembro PHP, la búsqueda comprueba la clase, sus traits y sus padres. Las llamadas encadenadas usan el tipo de la propiedad o el retorno del método anterior. Si hay varias definiciones posibles, el editor ofrece una lista con rutas y números de línea.
6. Con LSP habilitado se consulta primero al servidor de lenguaje. El cliente acepta ubicaciones UTF-16 y pide al SDK el texto de los archivos dentro del proyecto. Si no quedan resultados válidos se usa el análisis local.
7. Cada salto conserva la selección y el desplazamiento para volver atrás. Cuando la declaración pertenece a otro archivo se muestra una copia de solo lectura. El SDK 2.11.1 solo vincula el editor al archivo abierto desde el árbol. El contenido de una definición externa nunca se envía al guardado del original.

## Límites y privacidad

- El analizador admite hasta 2 000 000 de caracteres por archivo. El worker se reinicia si tarda más de cinco segundos. Después de una edición espera 180 ms antes de reanalizar el documento.
- Cada salto admite hasta 72 rutas de lectura distintas, 4 000 000 de caracteres leídos en total y 120 pasos de resolución. El historial conserva hasta 30 posiciones por sentido con un límite adicional para el texto de las vistas.
- El resolutor busca el `composer.json` válido más cercano, con un máximo de diez carpetas ascendentes además de la raíz del proyecto. Reconoce `autoload`, `autoload-dev` y `config.vendor-dir`. Para las clases de dependencias consulta, por orden, `vendor/composer/autoload_psr4.php`, `vendor/composer/installed.json`, `vendor/composer/autoload_classmap.php` y `composer.lock` (incluidos los paquetes de desarrollo). Lee los mapas PHP como texto y solo reconoce rutas literales de una línea basadas en `$vendorDir` o `$baseDir`. Omite los índices opcionales que superen el límite de 2 000 000 de bytes por archivo del servidor.
- En JavaScript y TypeScript se comprueban extensiones, índices y alias locales. Se siguen hasta seis configuraciones JSON relacionadas, incluidas referencias y extensiones locales de `tsconfig`. En Go se examinan hasta 32 archivos de un paquete sin los `_test.go`. Los resolutores locales no recrean toda la cadena de compilación de cada lenguaje.
- Para una función o constante importada sin correspondencia directa, puede examinar hasta 24 archivos PHP en un máximo de tres carpetas del espacio de nombres PSR-4. No recorre el proyecto completo. Las entradas simples de `classmap` se prueban como archivos explícitos o directorios con una clase por archivo.
- Solo solicita rutas relativas al proyecto mediante el SDK. Rechaza rutas absolutas, segmentos `..`, rutas bajo `.git` y esquemas de URL. El host controla los permisos y enlaces simbólicos. Cambiar de proyecto o iniciar otro salto cancela la búsqueda previa.
- Los metadatos JSON y los índices de Composer se guardan en memoria un máximo de diez segundos antes de volver a comprobarlos. Para refrescar una definición que ha cambiado en disco, vuelve al origen y realiza el salto de nuevo. Solo se guardan en las preferencias del dispositivo los interruptores del clic directo y del ajuste de líneas.
- Los tipos inferidos son aproximados. La versión estándar no ejecuta PHP, Composer, configuración de servicios ni código del proyecto. La variante LSP puede ejecutar procesos con los permisos de la cuenta del host. Consulta [permisos y privacidad](lsp.es.md#permisos-y-privacidad).

Consulta el [contrato de editores de archivos del SDK](https://github.com/openchamber/openchamber/blob/main/packages/sdk/API.md#file-editors) para los detalles de `onFileOpen`, `onFileSnapshot` y `onFileSaved`.
