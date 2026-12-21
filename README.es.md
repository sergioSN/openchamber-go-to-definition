# Go to Definition para OpenChamber

[English](README.md) · [Descargar ZIP](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/015163e0dd547ee570132ae14f99912cc8721178/v1.1.1/openchamber-go-to-definition.zip) · [Ejemplos](examples) · [Desarrollo y pruebas](docs/development.es.md)

Haz clic en `total` dentro de `$this->pricing->total($items)` para ver dónde se declara el método. El editor sigue el `use`, abre `Pricing.php` y resalta la línea exacta. Puedes seguir otras llamadas y volver con **Alt + ←** sin perder tu posición ni los cambios sin guardar.

| Llamada en `Checkout.php` | Definición en `Pricing.php` |
| --- | --- |
| ![El editor subraya total en la línea 18 de Checkout.php](docs/images/call.png) | ![Declaración de total resaltada en la línea 13 de Pricing.php](docs/images/definition.png) |

## Instalar

1. En OpenChamber **2.11.0 o posterior**, abre **Configuración → Extensiones → Añadir extensión**.
2. Pega la dirección de Git de abajo o elige **Examinar archivo ZIP** y selecciona [el paquete estándar](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/015163e0dd547ee570132ae14f99912cc8721178/v1.1.1/openchamber-go-to-definition.zip).
3. Añade la extensión y autoriza el acceso a los archivos. Puedes limitarlo a un proyecto en el diálogo de instalación.
4. Abre un archivo compatible desde **Archivos**. Si ves el editor nativo, pulsa el icono del ojo **Vista previa**. Busca la barra **Go to Definition** encima del código. En la configuración puede figurar como **Sin panel** porque se abre en el propio archivo.

```text
https://github.com/sergioSN/openchamber-go-to-definition.git
```

El repositorio y el ZIP estándar incluyen el editor compilado. No necesitas instalar herramientas de desarrollo, un modelo de IA ni servidores de lenguaje. La interfaz sigue el tema de OpenChamber y está disponible en español e inglés.

**Actualizar a 1.1.1.** Guarda tus cambios primero. Si instalaste por Git, busca actualizaciones en **Configuración → Extensiones**. Si instalaste por ZIP, sustituye la variante anterior por el ZIP 1.1.1 correspondiente. Después vuelve a abrir el archivo en Vista previa.

**¿Vista previa en blanco en OpenChamber Web?** Desactiva el icono del ojo para comprobar el código en el editor nativo y vuelve a activarlo para recargar la vista previa. Si tienes cambios sin guardar, haz una copia antes de cerrar la pestaña o recargar el navegador. Si sigue sin aparecer la barra, comprueba que la extensión está activa para ese proyecto en **Configuración → Extensiones**.

## Lenguajes y ejemplos

El análisis local sigue referencias del proyecto a partir de las importaciones, los tipos visibles y la estructura de sus archivos. Pulsa el nombre de un lenguaje para abrir un ejemplo.

| Lenguaje | Archivos | Qué puedes seguir |
| --- | --- | --- |
| [PHP](examples/shop/src/Controller/Checkout.php#L18) | `.php` | `use`, `use function`, alias, clases, propiedades tipadas, métodos, traits, herencia y Composer |
| [JavaScript](examples/languages/calls/summary.js#L3) y [TypeScript](examples/languages/calls/receipt.ts#L4) | `.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts` | Importaciones, reexportaciones, CommonJS, objetos, clases y alias de `tsconfig` o `jsconfig` |
| React con [JSX](examples/languages/calls/Cart.jsx#L4) o [TSX](examples/languages/calls/Cart.tsx#L4) | `.jsx`, `.tsx` | Componentes importados y funciones en expresiones JSX |
| [Vue](examples/languages/calls/Receipt.vue#L6) | `.vue` | Componentes, llamadas y eventos en plantillas, importaciones de `script setup` |
| [Python](examples/languages/calls/receipt.py#L5) | `.py`, `.pyi` | Importaciones absolutas y relativas, alias, paquetes, clases y métodos |
| [Java](examples/languages/calls/Receipt.java#L7) | `.java` | Paquetes, importaciones estáticas, métodos y campos tipados |
| [C#](examples/languages/calls/Receipt.cs#L7) | `.cs` | Espacios de nombres, `using`, alias, `using static` y métodos |
| [Go](examples/languages/calls/receipt.go#L6) | `.go` | Paquetes locales según `go.mod`, funciones y métodos con receptor |
| [Rust](examples/languages/calls/main.rs#L5) | `.rs` | `use`, `mod`, alias, `crate`, `super` e implementaciones `impl` |

No hay cobertura universal. Una llamada dinámica, una dependencia externa, un método mágico o un tipo que solo se conoce en ejecución pueden quedar sin resolver. Si hay varias definiciones candidatas, puedes elegir por archivo y línea.

## Prueba dos recorridos

- **PHP.** Abre [`examples/shop`](examples/shop) como proyecto. En [`Checkout.php`](examples/shop/src/Controller/Checkout.php#L18), pulsa `total` para ir a [`Pricing.php`, línea 13](examples/shop/src/Service/Pricing.php#L13). Pulsa `apply` para seguir hasta [`Discount.php`, línea 9](examples/shop/src/Support/Discount.php#L9). Vuelve al origen y prueba `formatPrice`. El alias de `use function` lleva a [`money.php`](examples/shop/src/Support/money.php#L7).
- **Vue → TypeScript → JavaScript.** Abre [`examples/languages`](examples/languages). Pulsa `calculate` en la plantilla de [`Receipt.vue`](examples/languages/calls/Receipt.vue#L6) y luego `subtotal` en [`price.ts`](examples/languages/pricing/price.ts#L4). Llegarás a [`amount.js`](examples/languages/pricing/amount.js#L1).

| Llamada desde una plantilla Vue | Definición en TypeScript |
| --- | --- |
| ![Llamada a calculate en la plantilla Vue](docs/images/vue-call.png) | ![Función calculate declarada en price.ts](docs/images/vue-definition.png) |

### Librerías PHP instaladas con Composer

En un comando de Symfony Console, pulsa `InputInterface` en `run(InputInterface $input)` para abrir `vendor/symfony/console/Input/InputInterface.php`. Pulsa `getOption` en `$input->getOption('format')` para ir a la declaración del método en la interfaz. También puedes seguir un método heredado como `$this->addOption(...)` hasta `Command.php`.

Abre el proyecto que contiene `composer.json`. OpenChamber necesita poder leer el código PHP instalado dentro de ese proyecto. Puedes mantener `vendor/` en `.gitignore`. Si las dependencias solo están dentro de un contenedor, comparte la carpeta con el entorno que ejecuta OpenChamber o ejecuta OpenChamber en ese entorno. `composer.lock` permite localizar la librería, pero no contiene su código. La extensión nunca descarga paquetes.

Si el árbol oculta las dependencias, haz esta comprobación de solo lectura en una terminal, desde la raíz del proyecto y en el entorno que ejecuta OpenChamber. Si Composer usa otra carpeta, cambia `vendor` por esa ruta.

```sh
test -r vendor/symfony/console/Input/InputInterface.php && echo "Accesible" || echo "Falta o no se puede leer"
```

## Controles y guardado

| Acción | Cómo hacerlo |
| --- | --- |
| Ir a la definición | Clic en el símbolo, **Ctrl / ⌘ + clic** o **F12** |
| Reservar los clics normales para editar | Desactiva el botón del puntero en la barra del editor |
| Atrás y adelante | Flechas de la barra o **Alt + ← / →** |
| Volver directamente al archivo original | Flecha con barra vertical |
| Copiar la ruta del destino | Clic en la ruta de la barra de la extensión |
| Buscar en el archivo visible | Lupa o **Ctrl / ⌘ + F** |
| Cancelar la búsqueda de una definición | **Esc** |

**Solo es editable el archivo que abriste desde el árbol.** Los demás archivos se muestran completos en modo de lectura dentro de la misma vista. Para editar el destino, ábrelo desde **Archivos**. Si guardas mientras consultas una definición, OpenChamber guarda el documento original. El [SDK 2.11.1](https://github.com/openchamber/openchamber/blob/main/packages/sdk/API.md#file-editors) permite añadir un editor en Vista previa. No ofrece una API para interceptar clics en el editor nativo ni para abrir otra pestaña nativa en una línea concreta.

## Variante opcional con LSP

Si trabajas con tipos inferidos o llamadas que el análisis local no identifica, puedes usar el [ZIP con LSP](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/015163e0dd547ee570132ae14f99912cc8721178/v1.1.1/openchamber-go-to-definition-lsp.zip). Las dos versiones tienen el mismo identificador. Instala solo una.

Esta variante pide permiso para ejecutar un servicio en el equipo de OpenChamber. Requiere el servidor del lenguaje instalado allí. El botón **LSP** empieza desactivado en cada editor. Actívalo solo si confías en el proyecto y en el servidor, que se ejecuta con tus permisos. Si no obtiene una definición, la extensión intenta el análisis local. Hemos probado el recorrido completo con servidores reales de TypeScript y Python. [Servidores compatibles, permisos y configuración](docs/lsp.es.md).

## Privacidad y límites

- La versión estándar pide `files`, que agrupa lectura y escritura en OpenChamber. Para localizar definiciones solo consulta archivos y directorios del proyecto. El guardado del original lo gestiona OpenChamber.
- El análisis estándar se ejecuta en el navegador. No ejecuta código del proyecto ni envía el contenido a servicios externos. Solo persisten en el dispositivo las preferencias de clic y ajuste de líneas cuando el host lo permite.
- Se analizan hasta 2 millones de caracteres por archivo. Cada salto tiene límites de lectura y tiempo. [Detalles técnicos](docs/development.es.md).
- Probado en OpenChamber Web 2.11.1 con Chromium en Linux. La extensión de OpenChamber para VS Code no carga estos editores.

[Licencia MIT](LICENSE) · [Licencias de los componentes incluidos](NOTICE)
