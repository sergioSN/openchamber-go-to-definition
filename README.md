# Go to Definition para OpenChamber

[English](docs/README.en.md) · [Proyecto de ejemplo](examples/shop) · [Desarrollo y pruebas](docs/development.md)

Haz clic en `total` dentro de `$this->pricing->total($items)` y llegarás a la declaración de `Pricing::total()` en su archivo PHP. Sigue otra llamada o vuelve a la línea en la que estabas, con tus cambios y el historial de deshacer intactos.

| Llamada en `Checkout.php` | Definición en `Pricing.php` |
| --- | --- |
| ![El puntero subraya total en la línea 18 de Checkout.php](docs/images/call.png) | ![Línea 13 de Pricing.php con la declaración de total resaltada](docs/images/definition.png) |

## Instalar

1. En OpenChamber 2.11.0 o posterior, abre **Configuración → Extensiones → Añadir extensión**.
2. Pega la URL de Git de abajo o selecciona **Examinar archivo ZIP** y elige `openchamber-go-to-definition.zip`.
3. Pulsa **Añadir** y autoriza el acceso a los archivos del proyecto. Si prefieres limitarlo a un proyecto, selecciona su carpeta en el diálogo de instalación.
4. Abre un `.php` desde **Archivos**. Si ves el editor nativo, activa **Vista previa** con el icono del ojo. La extensión aparece en el propio archivo y puede figurar como **Sin panel** en la configuración.

```text
https://github.com/sergioSN/openchamber-go-to-definition.git
```

El repositorio incluye el JavaScript compilado. Para usar la extensión no necesitas instalar PHP, Composer, Node ni un servidor de lenguaje. La interfaz se adapta al tema de OpenChamber y está disponible en español e inglés.

## Probar el salto

Abre [`examples/shop`](examples/shop) como proyecto y entra en [`src/Controller/Checkout.php`](examples/shop/src/Controller/Checkout.php).

- Haz clic en `total` en la línea 18. El tipo de la propiedad inyectada lleva a [`Pricing.php`, línea 13](examples/shop/src/Service/Pricing.php#L13).
- Desde allí, pulsa `apply` para ver [`Discount.php`, línea 9](examples/shop/src/Support/Discount.php#L9).
- Vuelve al archivo original y pulsa `formatPrice`. El `use function … as formatPrice` lleva a [`money.php`, línea 7](examples/shop/src/Support/money.php#L7).

| Acción | Cómo hacerlo |
| --- | --- |
| Ir a la definición | Clic en el símbolo, **Ctrl + clic** o **⌘ + clic** |
| Colocar el cursor sin saltar | Desactiva el botón del puntero en la barra del editor |
| Ir con el teclado | **F12** o el botón de la flecha curva con el cursor en el símbolo |
| Atrás y adelante | Flechas de la barra o **Alt + ← / →** |
| Volver directamente al archivo original | Botón de la flecha con barra vertical |
| Buscar en el archivo visible | Lupa de la extensión o **Ctrl / ⌘ + F** |
| Cancelar la búsqueda de una definición | **Esc** |

El botón de ajuste de líneas permite leer código largo en un panel estrecho. Si el host lo permite, el clic directo y el ajuste de líneas se recuerdan en el dispositivo.

## Edición y guardado

La extensión registra un editor de archivos PHP mediante [`contributes.fileEditors`](https://github.com/openchamber/openchamber/blob/main/packages/sdk/API.md#file-editors). En el SDK 2.11.1 no hay un método para interceptar clics en el editor nativo ni para abrir una pestaña nativa en una línea concreta.

**El archivo que abriste desde Archivos es el único editable.** OpenChamber conserva su pestaña y gestiona el guardado, el autoguardado y los finales de línea. Los saltos a otros archivos muestran su contenido completo en modo de solo lectura dentro del editor. La ruta de la extensión indica qué archivo estás viendo. Haz clic en esa ruta para copiarla y abre el archivo desde el árbol si quieres editarlo. Guardar mientras consultas una definición siempre conserva el contenido del archivo de origen.

## Qué resuelve

- Importaciones `use`, `use function` y `use const`, alias, importaciones agrupadas y nombres cualificados.
- Clases, interfaces, traits, enumeraciones, propiedades, constantes y métodos. También `self`, `static`, `parent` y métodos heredados.
- Parámetros y propiedades tipadas, promoción de propiedades del constructor, asignaciones con `new`, acceso `?->` y cadenas con retornos tipados. También reconoce tipos en `catch` y algunas alternativas de `match`, `?:` y `??`. Si hay varios destinos, puedes elegir.
- Mapeos PSR-4 de `autoload` y `autoload-dev`, `autoload.files`, entradas simples de `classmap` y dependencias con metadatos de Composer en `vendor/composer/installed.json`.

El análisis es estático. Una llamada dinámica, un método mágico o una variable sin tipo conocido pueden quedar sin resolver. El plugin comprueba la declaración PHP antes de mostrarla. En proyectos sin Composer prueba ubicaciones habituales como `src/` y `app/`.

## Permisos y límites

OpenChamber agrupa lectura y escritura en el permiso `files`. La extensión solo invoca `stat`, `listDir` y `readFile` para buscar definiciones dentro del proyecto. Entrega al host el contenido del documento original cuando este le pide guardar. No ejecuta PHP, no llama a modelos ni envía el código a servicios externos.

El análisis admite hasta 2 millones de caracteres por archivo. Para funciones o constantes importadas sin una ruta directa, se examinan hasta 24 archivos PHP en las carpetas correspondientes al espacio de nombres. El historial y los resultados se mantienen en memoria durante la sesión del editor. [Más detalles técnicos](docs/development.md).

Probado con OpenChamber Web 2.11.1 y Chromium. La extensión de OpenChamber para VS Code no carga estos editores.

[Licencia MIT](LICENSE) · [Licencias de los componentes incluidos](NOTICE)
