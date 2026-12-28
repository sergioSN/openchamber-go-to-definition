# Servidores de lenguaje opcionales

[Guía de uso](../README.es.md) · [English](lsp.md) · [Pruebas reproducibles](development.es.md)

La instalación por Git y el [ZIP estándar](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/015163e0dd547ee570132ae14f99912cc8721178/v1.1.1/openchamber-go-to-definition.zip) funcionan por sí solos. Empieza por ahí para seguir importaciones y métodos con un tipo visible en el código.

Un servidor de lenguaje puede ayudar cuando el tipo depende de otra función. Por ejemplo, si `const cart = load()` recibe un objeto y llamas a `cart.checkout()`, el servidor de TypeScript puede seguir la función `load` y localizar la clase que declara `checkout`. La variante opcional consulta al servidor mediante el protocolo LSP y usa el análisis de la extensión cuando la consulta falla o no encuentra la definición.

## Configuración

1. Instala el servidor correspondiente en la máquina que ejecuta **OpenChamber**. Si usas OpenChamber desde el navegador en otro equipo, el ejecutable debe estar en el `PATH` del proceso de OpenChamber en el servidor.
2. Descarga [`openchamber-go-to-definition-lsp.zip`](https://raw.githubusercontent.com/sergioSN/openchamber-go-to-definition/015163e0dd547ee570132ae14f99912cc8721178/v1.1.1/openchamber-go-to-definition-lsp.zip). Si ya tienes la extensión estándar, guarda tus cambios y quítala antes de instalar esta variante. Ambas usan `go-to-definition`.
3. En **Configuración → Extensiones → Añadir extensión**, selecciona el ZIP. Revisa los permisos de archivos y de ejecución del servicio. El servicio se incluye solo en este ZIP.
4. Abre un archivo desde **Archivos → Vista previa** y pulsa **LSP**. Comprueba la carpeta que muestra la confirmación y pulsa **Activar LSP** si confías en el proyecto. El servidor de lenguaje se inicia al solicitar la primera definición.
5. Pulsa una referencia o usa **F12**. Si la definición es única, el estado indica el nombre del servidor o **Análisis local**. Pulsa de nuevo **LSP** para dejar de usar servidores. La activación no se guarda entre editores.

<a name="server-commands"></a>

## Comandos de los servidores

El ZIP opcional ejecuta estos comandos fijos en el equipo de OpenChamber y usa la entrada y la salida estándar. Instala fuera del proyecto solo los servidores que necesites. Cada uno tiene su propia licencia y sus propios requisitos.

| Lenguaje | Comando del host | Alcance de las pruebas |
| --- | --- | --- |
| JavaScript, TypeScript, JSX y TSX | `typescript-language-server --stdio` | Servidor real con TypeScript, incluida la interfaz de OpenChamber Web |
| Python | `pyright-langserver --stdio` | Servidor real a través del servicio local |
| PHP | `intelephense --stdio` | Análisis local y recuperación cuando falta el servidor |
| Vue | `vue-language-server --stdio` | Análisis local. Las versiones en modo híbrido pueden requerir integración adicional con TypeScript |
| Java | `jdtls` | Análisis local |
| C# | `csharp-ls` | Análisis local |
| Go | `gopls` | Análisis local |
| Rust | `rust-analyzer` | Análisis local |

En las filas que solo tienen pruebas de análisis local, el comando está configurado y su funcionamiento depende de la versión y los requisitos del servidor. OpenChamber debe poder iniciar el ejecutable directamente, sin un intérprete de comandos. En Windows se buscan ejecutables `.exe`. Los lanzadores `.cmd` requieren un ejecutable compatible. Las pruebas se hicieron en Linux.

### Ejemplo para TypeScript y Python

En un equipo de desarrollo con Node.js 24.14 o posterior y pnpm 12.30.1 puedes instalar ambos servidores en una carpeta de herramientas de tu cuenta. Este ejemplo para Linux y macOS no modifica el proyecto abierto.

```sh
tools="$HOME/.local/share/oc-language-servers"
mkdir -p "$tools"
pnpm --dir "$tools" add --ignore-workspace --ignore-scripts --save-exact typescript@5.9.3 typescript-language-server@6.1.0 pyright@1.1.414
export PATH="$tools/node_modules/.bin:$PATH"
command -v typescript-language-server
command -v pyright-langserver
```

Inicia OpenChamber en esa sesión. Si ya estaba en marcha, reinícialo con ese `PATH`. En una instalación como servicio, el entorno debe configurarse donde se inicia el proceso.

## Permisos y privacidad

**Usa esta variante solo con proyectos y servidores de confianza.** Un [servicio de OpenChamber](https://github.com/openchamber/openchamber/blob/main/packages/sdk/GUEST_SERVICES.md) se ejecuta con los permisos de la cuenta del host. La lista de ejecutables describe lo que arranca la extensión. Los servidores pueden leer otros archivos, indexar el proyecto, usar la red o lanzar herramientas de compilación según su configuración.

- El editor envía al servicio local la raíz del proyecto, la ruta, el texto visible y la posición del cursor. Si navegas desde una vista de lectura y ambos archivos usan el mismo servidor, incluye el documento de origen para respetar los cambios sin guardar.
- El servicio escucha en `127.0.0.1` y exige el token de OpenChamber. Comprueba las rutas reales de entrada y salida, descarta destinos ajenos al proyecto y no reenvía el token a los procesos de lenguaje. Se excluyen del `PATH` directorios del proyecto. Ninguna importación puede elegir el comando que arranca el servicio.
- La extensión solicita `textDocument/definition` y rechaza solicitudes de edición del servidor. No instala servidores ni acepta comandos del proyecto. El servicio no guarda los documentos en disco.
- Se mantienen hasta dos sesiones de lenguaje por servicio, separadas por proyecto y ejecutable. Una búsqueda que tarda más de 14 segundos cede el paso al análisis local. Los procesos de lenguaje se cierran tras 60 segundos de inactividad. Desactivar LSP impide nuevas consultas desde ese editor.
- Para regresar a la versión estándar, guarda tus cambios, quita la extensión con LSP e instala la [versión por Git o ZIP](../README.es.md#instalar).
