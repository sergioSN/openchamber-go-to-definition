# Desarrollo y pruebas

[Guía de uso](../README.md) · [English guide](README.en.md) · [Ejemplo PHP](../examples/shop)

## Compilar

Usa Node.js 24.14 o posterior y npm. Desde la raíz de la copia de trabajo, ejecuta los siguientes comandos.

```sh
npm ci
npm run lint
npm run bundle
```

El último comando genera `dist/openchamber-go-to-definition.zip` y la carpeta `dist/extension/`. Puedes instalar cualquiera de los dos desde **Configuración → Extensiones**. La instalación desde Git utiliza los archivos ya compilados del repositorio. Antes de publicar un cambio en el editor, incluye en el mismo commit las versiones regeneradas de `editor/main.js` y `NOTICE`.

| Comando | Qué comprueba o genera |
| --- | --- |
| `npm run build` | Empaqueta el editor y el analizador, prueba el worker compilado sin los globales de Node y genera los avisos de licencia. |
| `npm run check` | Comprueba los tipos y ejecuta el validador oficial de paquetes del SDK. |
| `npm test` | Compila, valida y ejecuta las pruebas de navegación, resolución de rutas, cancelación y guardado. |
| `npm run bundle` | Ejecuta las pruebas, valida la carpeta de distribución y compara el contenido descomprimido con los archivos originales. |
| `npm run format` | Aplica el formato de Prettier al código fuente. |

## Probar en OpenChamber Web

La prueba completa usa Chrome o Chromium, Playwright y el servidor de OpenChamber Web 2.11.1. El servidor de prueba es opcional y se instala por separado para mantener pequeñas las dependencias de desarrollo.

```sh
npm install --prefix dist/host @openchamber/web@2.11.1
npm run test:web
```

La prueba crea un directorio temporal con su propio perfil y una copia de `examples/shop`. Inicia el servidor en el equipo local, instala el ZIP desde la interfaz, acepta el permiso de archivos y abre `Checkout.php` desde el árbol. Comprueba los saltos y el historial mediante clics y teclado, el guardado manual y la acción de deshacer, incluida la lectura del contenido final en disco. Prueba también el selector de destinos, una declaración fuera de la pantalla y el intercambio de cambios sin guardar con la vista de código nativa. Al terminar cierra el navegador y el servidor y retira el directorio temporal.

El flujo se ha probado en Linux, en español, con Chromium. Para adaptar el entorno puedes definir estas variables antes de ejecutar la prueba.

| Variable | Uso |
| --- | --- |
| `CHROME_BIN` | Ruta al ejecutable de Chrome o Chromium si no se encuentra automáticamente. |
| `OPENCHAMBER_BIN` | Ruta a un ejecutable de OpenChamber Web ya instalado. |
| `OPENCHAMBER_TEST_ROOT` | Directorio existente en el que crear el perfil temporal. Usa una ubicación fuera de las carpetas ignoradas por Git para que el árbol muestre el proyecto. |
| `SCREENSHOTS=1` | Actualiza `docs/images/call.png` y `docs/images/definition.png` desde el panel real de Archivos. |

Si falla una comprobación con el navegador abierto, revisa `dist/web-failure.png`. No incluyas esa captura en el paquete.

## Cómo se resuelve un salto

1. El SDK entrega el documento a `src/main.ts`. CodeMirror conserva el texto, la selección y el historial de deshacer del archivo de origen. El editor envía a OpenChamber el estado de cambios y responde a las solicitudes de guardado y de cambio de vista mediante `src/draft.ts`.
2. `src/php.ts` recorre el árbol de sintaxis de `php-parser` en un worker local. `src/names.ts` mantiene los alias de cada espacio de nombres para clases, funciones y constantes por separado. El índice contiene rangos de texto, declaraciones y referencias con tipos posibles.
3. Al pulsar una referencia, `src/resolve.ts` comprueba primero los documentos que ya conoce. El contenido sin guardar del original tiene prioridad sobre la versión en disco. Si necesita otros archivos, `src/composer.ts` propone rutas relativas a partir de Composer y de convenciones de nombres. Antes de navegar, el resolutor busca la declaración con el nombre y el tipo correctos en el archivo candidato.
4. Si el destino es un miembro, la búsqueda comprueba la clase, sus traits y sus padres. Las llamadas encadenadas usan el tipo de la propiedad o el retorno del método anterior. Si hay varias definiciones posibles, el editor ofrece una lista con rutas y números de línea.
5. Cada salto conserva la selección y el desplazamiento para volver atrás. Cuando la declaración pertenece a otro archivo se muestra una copia de solo lectura. El SDK 2.11.1 solo vincula el editor al archivo abierto desde el árbol. El contenido de una definición externa nunca se envía al guardado del original.

## Límites y privacidad

- El analizador admite hasta 2 000 000 de caracteres por archivo. El worker se reinicia si tarda más de cinco segundos. Después de una edición espera 180 ms antes de reanalizar el documento.
- Cada salto admite hasta 72 rutas de lectura distintas, 4 000 000 de caracteres leídos en total y 120 pasos de resolución. El historial conserva hasta 30 posiciones por sentido con un límite adicional para el texto de las vistas.
- El resolutor busca el `composer.json` válido más cercano, con un máximo de diez carpetas ascendentes además de la raíz del proyecto. Reconoce `autoload` y `autoload-dev`. Para las dependencias usa los datos de `vendor/composer/installed.json`, con soporte para `config.vendor-dir` y la disposición habitual `proveedor/paquete`.
- Para una función o constante importada sin correspondencia directa, puede examinar hasta 24 archivos PHP en un máximo de tres carpetas del espacio de nombres PSR-4. No recorre el proyecto completo. Las entradas simples de `classmap` se prueban como archivos explícitos o directorios con una clase por archivo.
- Solo solicita rutas relativas al proyecto mediante el SDK. Rechaza rutas absolutas, segmentos `..`, rutas bajo `.git` y esquemas de URL. El host controla los permisos y enlaces simbólicos. Cambiar de proyecto o iniciar otro salto cancela la búsqueda previa.
- Los metadatos de Composer se guardan en memoria un máximo de diez segundos antes de volver a comprobarlos. Para refrescar una definición que ha cambiado en disco, vuelve al origen y realiza el salto de nuevo. Solo se guardan en las preferencias del dispositivo los interruptores del clic directo y del ajuste de líneas.
- Los tipos inferidos son aproximados. No se ejecutan PHP, Composer, configuración de servicios ni código del proyecto. Los métodos mágicos, la resolución dinámica de dependencias, la generación de clases y ciertos flujos de control pueden carecer de destino o tener más de uno.

Consulta el [contrato de editores de archivos del SDK](https://github.com/openchamber/openchamber/blob/main/packages/sdk/API.md#file-editors) para los detalles de `onFileOpen`, `onFileSnapshot` y `onFileSaved`.
