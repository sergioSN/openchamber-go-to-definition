import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import { accessSync, constants, realpathSync, statSync } from 'node:fs'
import { basename, delimiter, isAbsolute, join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createMessageConnection, type MessageConnection } from 'vscode-jsonrpc/node.js'
import { commands, type Response } from './protocol.ts'
import { locationsFor, type Document } from './paths.ts'

const TIMEOUT = 14_000
const IDLE = 60_000
const expired = Symbol('timeout')

function withTimeout<T>(job: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(expired), ms)
    job.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

function outside(root: string, path: string) {
  if (!isAbsolute(path)) return false
  const to = relative(root, path)
  return to === '..' || to.startsWith('..' + sep) || isAbsolute(to)
}

// The local process gets a limited environment. In particular it must never
// receive OpenChamber's service token or a PATH entry from the current project.
export function childEnvironment(root: string, env: NodeJS.ProcessEnv) {
  const paths = (env.PATH ?? '').split(delimiter).filter((path) => outside(root, path))
  const result: NodeJS.ProcessEnv = { PATH: paths.join(delimiter) }
  for (const key of [
    'HOME',
    'TMPDIR',
    'TMP',
    'TEMP',
    'LANG',
    'LC_ALL',
    'SystemRoot',
    'WINDIR',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'PATHEXT',
  ]) {
    if (env[key]) result[key] = env[key]
  }
  return result
}

// Resolve a fixed executable before spawning it. Never let the OS search the
// project working directory. Exclude symlinks pointing into the workspace.
export function programFor(root: string, language: Document['language'], environment: NodeJS.ProcessEnv) {
  const env = childEnvironment(root, environment)
  const [name, ...args] = commands[language]
  const paths = [...new Set((env.PATH ?? '').split(delimiter))].filter((path) => {
    try {
      return !!path && outside(root, realpathSync(path))
    } catch {
      return false
    }
  })
  env.PATH = paths.join(delimiter)
  for (const path of paths) {
    const executable = join(path, name + (process.platform === 'win32' ? '.exe' : ''))
    try {
      const actual = realpathSync(executable)
      if (!outside(root, actual) || !statSync(actual).isFile()) continue
      accessSync(actual, constants.X_OK)
      return { executable, args, env }
    } catch {
      /* Missing or non-executable. Keep checking the trusted PATH. */
    }
  }
}

class Server {
  private child: ChildProcessWithoutNullStreams
  private started: Promise<unknown>
  private rpc: MessageConnection
  private ready = false
  private version = 0
  private folders: { uri: string; name: string }[]
  private idle?: NodeJS.Timeout
  closed = false
  busy = false

  constructor(doc: Document, { executable, args, env }: NonNullable<ReturnType<typeof programFor>>) {
    this.child = spawn(executable, args, {
      cwd: doc.root,
      env,
      shell: false,
      windowsHide: true,
      stdio: 'pipe',
    })
    this.started = once(this.child, 'spawn')
    this.child.stderr.resume()
    this.child.stdin.on('error', () => this.terminate())
    this.child.once('error', () => this.terminate())
    this.child.once('exit', () => this.terminate())
    this.folders = [{ uri: pathToFileURL(doc.root).href, name: basename(doc.root) }]
    const rpc = (this.rpc = createMessageConnection(this.child.stdout, this.child.stdin))
    rpc.onClose(() => this.terminate())
    rpc.onError(() => this.terminate())
    rpc.onRequest('workspace/configuration', (p: { items: unknown[] }) => p.items.map(() => null))
    rpc.onRequest('workspace/workspaceFolders', () => this.folders)
    rpc.onRequest('workspace/applyEdit', () => ({ applied: false }))
    for (const method of [
      'client/registerCapability',
      'client/unregisterCapability',
      'window/workDoneProgress/create',
      'window/showMessageRequest',
    ]) {
      rpc.onRequest(method, () => null)
    }
    rpc.listen()
  }

  private async query(doc: Document) {
    // A missing interpreter can fail even after the executable was found.
    // Do not write JSON-RPC to a pipe that was never connected.
    await this.started
    if (!this.ready) {
      const response = await this.rpc.sendRequest<{ capabilities?: { positionEncoding?: string } }>(
        'initialize',
        {
          processId: process.pid,
          clientInfo: { name: 'OpenChamber Go to Definition' },
          rootUri: this.folders[0]!.uri,
          workspaceFolders: this.folders,
          capabilities: {
            general: { positionEncodings: ['utf-16'] },
            textDocument: { definition: { linkSupport: true } },
            workspace: { configuration: true, workspaceFolders: true, applyEdit: false },
          },
          // A syntax-only TS server can answer an early request before the
          // project graph is ready, missing symbols from imported modules.
          initializationOptions:
            commands[doc.language][0] === 'typescript-language-server'
              ? { disableAutomaticTypingAcquisition: true, tsserver: { useSyntaxServer: 'never' } }
              : doc.language === 'rust'
                ? {
                    cargo: { buildScripts: { enable: false } },
                    procMacro: { enable: false },
                    checkOnSave: false,
                  }
                : undefined,
        },
      )
      const encoding = response.capabilities?.positionEncoding
      if (encoding && encoding !== 'utf-16') throw new Error('Unsupported offsets')
      await this.rpc.sendNotification('initialized', {})
      this.ready = true
    }
    const textDocument = { uri: doc.uri }
    const buffers = doc.original ? [doc.original, doc] : [doc]
    for (const buffer of buffers) {
      await this.rpc.sendNotification('textDocument/didOpen', {
        textDocument: {
          uri: buffer.uri,
          languageId: buffer.language,
          version: ++this.version,
          text: buffer.text,
        },
      })
    }
    try {
      const data = await this.rpc.sendRequest('textDocument/definition', {
        textDocument,
        position: doc.position,
      })
      return await locationsFor(data, doc.root)
    } finally {
      for (const { uri } of buffers.reverse()) {
        if (!this.closed) await this.rpc.sendNotification('textDocument/didClose', { textDocument: { uri } })
      }
    }
  }

  async definition(doc: Document): Promise<Response> {
    if (this.busy || this.closed) return { status: 'busy', locations: [] }
    this.busy = true
    clearTimeout(this.idle)
    try {
      const locations = await withTimeout(this.query(doc), TIMEOUT)
      return { status: 'ok', locations }
    } catch (error) {
      this.terminate()
      return { status: error === expired ? 'timeout' : 'unavailable', locations: [] }
    } finally {
      this.busy = false
      if (!this.closed) this.idle = setTimeout(() => void this.shutdown(), IDLE)
    }
  }

  private terminate() {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.idle)
    this.rpc.dispose()
    if (this.child.exitCode === null && this.child.signalCode === null && this.child.pid) {
      this.child.kill('SIGTERM')
      const child = this.child
      const force = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      }, 1200)
      force.unref()
      child.once('exit', () => clearTimeout(force))
    }
  }
  async shutdown() {
    if (this.closed) return
    this.busy = true
    clearTimeout(this.idle)
    if (this.ready) {
      try {
        await withTimeout(this.rpc.sendRequest('shutdown'), 700)
        await this.rpc.sendNotification('exit')
      } catch {
        /* The process may already be gone. */
      }
    }
    this.terminate()
  }
}

// Serializing requests per language prevents one frame's unsaved document
// from being visible to another frame during a lookup.
const servers = new Map<string, Server>()
export async function definition(doc: Document): Promise<Response> {
  const id = JSON.stringify([doc.root, commands[doc.language][0]])
  for (const [key, server] of servers) if (server.closed) servers.delete(key)
  let server = servers.get(id)
  if (!server) {
    const program = programFor(doc.root, doc.language, process.env)
    if (!program) return { status: 'unavailable', locations: [] }
    if (servers.size >= 2) {
      const old = [...servers].find(([, s]) => !s.busy)
      if (!old) return { status: 'busy', locations: [] }
      servers.delete(old[0])
      void old[1].shutdown()
    }
    server = new Server(doc, program)
    servers.set(id, server)
  }
  return server.definition(doc)
}
export async function shutdown() {
  await Promise.all([...servers.values()].map((s) => s.shutdown()))
  servers.clear()
}
