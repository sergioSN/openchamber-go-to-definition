import { EditorView } from '@codemirror/view'
import { openSearchPanel } from '@codemirror/search'
import { connectHost, HostRequestError, type FileEditorDocument } from '@openchamber/sdk'
import { applyHostReady } from '@openchamber/sdk/ui'
import { Analyzer, AnalysisFailed } from './analyzer.ts'
import { projectFile } from './composer.ts'
import { Draft } from './draft.ts'
import { projectReader } from './files.ts'
import { editorState, mark, phrases, translation, wrapping, wrapLines } from './editor.ts'
import { labels } from './labels.ts'
import { serverDefinitions } from './lsp/client.ts'
import { LookupLimit, resolveDefinition } from './resolve.ts'
import { linkAt, normalizeLines, type Destination, type Source, type Span } from './symbols.ts'

const host = connectHost()
const element = (id: string) => document.getElementById(id)!
const button = (id: string) => element(id) as HTMLButtonElement
const choices = element('choices')
const status = element('status')
const pathLabel = element('path').querySelector('bdi')!
const trust = element('trust') as HTMLDialogElement
const hasService = document.documentElement.hasAttribute('data-lsp')
button('lsp').hidden = !hasService
let serviceBytes = false
let es = false
let t = labels(es)
let directory: string | null = null
let direct = true
let wrap = false
let preferencesLoaded = false
let preferencesChanged = false
let deviceStorage = false
let session: ReturnType<typeof openFile> | undefined

// Only UI preferences belong in storage. Never store file paths or text.
async function loadPreferences() {
  if (!deviceStorage || preferencesLoaded) return
  preferencesLoaded = true
  try {
    const stored = await host.storage.get('editor-options', { scope: 'device' })
    if (preferencesChanged || !stored || typeof stored !== 'object' || Array.isArray(stored)) return
    if (typeof stored.direct === 'boolean') direct = stored.direct
    if (typeof stored.wrap === 'boolean') wrap = stored.wrap
    button('direct').setAttribute('aria-pressed', String(direct))
    button('wrap').setAttribute('aria-pressed', String(wrap))
    session?.refresh()
  } catch {
    // The editor also works when the host disables device storage.
  }
}

function savePreferences() {
  preferencesChanged = true
  if (deviceStorage)
    void host.storage.set('editor-options', { direct, wrap }, { scope: 'device' }).catch(() => {})
}

function describe(error: unknown) {
  if (error instanceof AnalysisFailed) return t.analysis
  if (error instanceof LookupLimit) return t.limit
  if (error instanceof HostRequestError) {
    if (error.code === 'NOT_GRANTED' || error.code === 'DENIED') return t.denied
    if (error.code === 'NO_DIRECTORY' || error.code === 'BAD_PATH') return t.directory
    if (error.code === 'FILE_TOO_LARGE') return t.tooLarge
  }
  return t.failed
}

type Place = {
  preview?: Source
  anchor: number
  head: number
  top: number
  left: number
  highlight: Span | null
}

function openFile(file: Extract<FileEditorDocument, { encoding: 'text' }>) {
  const analyzer = new Analyzer()
  const { read, list } = projectReader(host)
  const back: Place[] = []
  const forward: Place[] = []
  let preview: Source | undefined
  let original: Source | undefined
  let indexPending: Promise<Source | undefined> | undefined
  let highlight: Span | null = null
  let request: AbortController | undefined
  let scheduled: number | undefined
  let dismiss: number | undefined
  let active = true
  let useServer = false
  let root = directory
  let path = projectFile(file.path, root)
  const actions: Parameters<typeof editorState>[4] = {
    direct: () => direct,
    lsp: () => useServer,
    links: () => (preview ?? original)?.index.links ?? [],
    jump: (pos) => void jump(pos),
    updated(state, changed) {
      if (!preview) originalState = state
      if (changed && !preview) {
        cancel()
        highlight = null
        host.reportFileChange(draft.edit(state.doc))
        original = undefined
        indexPending = undefined
        element('editor').setAttribute('aria-busy', 'true')
        clearTimeout(scheduled)
        scheduled = window.setTimeout(() => void indexDocument(), 180)
      }
      position()
    },
  }

  let originalState = editorState(normalizeLines(file.content), file.readOnly, wrap, es, actions, file.name)
  const draft = new Draft(originalState.doc)
  const view = new EditorView({ state: originalState, parent: element('editor') })

  function hint() {
    return direct ? t.click : /Mac|iPad|iPhone/.test(navigator.platform) ? t.cmd : t.ctrl
  }

  function message(text = hint(), kind = '') {
    clearTimeout(dismiss)
    status.textContent = text
    status.title = text
    status.dataset.kind = kind
    if (kind === 'error' || kind === 'copied') dismiss = window.setTimeout(() => message(), 5500)
  }

  function position() {
    const { state } = view
    const pos = state.selection.main.head
    const line = state.doc.lineAt(pos)
    element('position').textContent = `${t.line} ${line.number}, ${t.column} ${pos - line.from + 1}`
    button('go').disabled = !linkAt(actions.links(), pos) && !(useServer && state.wordAt(pos))
  }

  function toolbar() {
    button('lsp').disabled = !root || !path || root !== directory
    button('lsp').setAttribute('aria-pressed', String(useServer))
    button('back').disabled = !back.length
    button('forward').disabled = !forward.length
    button('origin').hidden = !preview
    button('path').hidden = !preview
    element('title').hidden = !!preview
    const displayed = preview?.path ?? path ?? file.name
    pathLabel.textContent = displayed
    button('path').title = `${t.path} · ${displayed}`
    button('path').setAttribute('aria-label', button('path').title)
    element('readonly').hidden = !preview && !file.readOnly
    element('readonly').title = preview ? t.external : t.readonly
    position()
  }

  function indexDocument() {
    clearTimeout(scheduled)
    if (original) return Promise.resolve(original)
    if (indexPending) return indexPending
    const doc = draft.doc
    if (doc.length > 2_000_000) {
      element('editor').setAttribute('aria-busy', 'false')
      message(t.tooLarge, 'error')
      return Promise.resolve(undefined)
    }
    const content = doc.toString()
    element('editor').setAttribute('aria-busy', 'true')
    if (!request) message(t.parsing, 'busy')
    indexPending = analyzer
      .analyze(content, path ?? file.name)
      .then((index) => {
        if (!active || doc !== draft.doc) return
        original = { path: path ?? file.name, content, index }
        element('editor').setAttribute('aria-busy', 'false')
        if (!request) message()
        position()
        return original
      })
      .catch(() => {
        if (!active || doc !== draft.doc) return
        indexPending = undefined
        element('editor').setAttribute('aria-busy', 'false')
        message(t.analysis, 'error')
        return undefined
      })
    return indexPending
  }

  function cancel() {
    request?.abort()
    request = undefined
    choices.hidden = true
    choices.querySelector('ul')!.replaceChildren()
    message()
  }

  function remember(stack: Place[]) {
    const { anchor, head } = view.state.selection.main
    stack.push({
      preview,
      anchor,
      head,
      top: view.scrollDOM.scrollTop,
      left: view.scrollDOM.scrollLeft,
      highlight,
    })
    while (stack.length > 30 || stack.reduce((n, p) => n + (p.preview?.content.length ?? 0), 0) > 5_000_000)
      stack.shift()
  }

  function show(place: Place, reveal: boolean) {
    cancel()
    preview = place.preview
    const state = preview
      ? editorState(preview.content, true, wrap, es, actions, preview.path)
      : originalState
    const bounded = (pos: number) => Math.min(pos, state.doc.length)
    const head = bounded(place.head)
    highlight = place.highlight && place.highlight.to <= state.doc.length ? place.highlight : null
    view.setState(state)
    view.dispatch({
      selection: { anchor: bounded(place.anchor), head },
      effects: [
        mark.of(highlight),
        wrapping.reconfigure(wrapLines(wrap)),
        phrases.reconfigure(translation(es)),
        ...(reveal ? [EditorView.scrollIntoView(head, { y: 'center', x: 'nearest' })] : []),
      ],
    })
    view.focus()
    if (!reveal) {
      view.scrollDOM.scrollTop = place.top
      view.scrollDOM.scrollLeft = place.left
    }
    toolbar()
  }

  function follow({ file: target, definition }: Destination) {
    remember(back)
    forward.length = 0
    const { from, to } = definition
    show(
      {
        preview: target.path === original?.path ? undefined : target,
        anchor: from,
        head: from,
        top: 0,
        left: 0,
        highlight: { from, to },
      },
      true,
    )
  }

  function choose(matches: Destination[]) {
    const list = choices.querySelector('ul')!
    for (const match of matches) {
      const row = document.createElement('li')
      const select = document.createElement('button')
      const line = match.file.content.slice(0, match.definition.from).split('\n').length
      select.textContent = `${match.file.path}:${line}`
      select.onclick = () => follow(match)
      row.append(select)
      list.append(row)
    }
    choices.hidden = false
    list.querySelector('button')?.focus()
  }

  async function jump(pos = view.state.selection.main.head) {
    cancel()
    if (!path || !root || directory !== root) return message(t.directory, 'error')
    const controller = new AbortController()
    request = controller
    message(t.loading, 'busy')
    try {
      const source = await indexDocument()
      if (!source || controller.signal.aborted) return
      const current = preview ?? source
      const link = linkAt(current.index.links, pos)
      if (!link && !useServer) return message(t.noSymbol, 'error')
      const context = {
        current,
        original: source,
        position: pos,
        read,
        list,
        analyze: analyzer.analyze,
        signal: controller.signal,
      }
      let results: Destination[] = []
      let missingDependency = ''
      let provider = ''
      let unavailable = false
      if (useServer) {
        try {
          const response = await serverDefinitions({ ...context, root, host, bytes: serviceBytes })
          results = response.matches
          if (results.length) provider = 'LSP · ' + response.server
        } catch {
          unavailable = true
        }
        if (controller.signal.aborted) return
      }
      if (!results.length && link) {
        results = await resolveDefinition(link.target, {
          ...context,
          missingDependency: (path) => {
            missingDependency = path
          },
        })
        if (useServer) provider = t.fallback
      }
      if (controller.signal.aborted) return
      if (results.length === 1) {
        follow(results[0]!)
        if (provider) message(provider, 'copied')
      } else if (results.length) {
        message(t.choose)
        choose(results)
      } else if (missingDependency) {
        const hint = `${t.dependency} ${missingDependency}`
        message(unavailable ? `${hint} · ${t.unavailable}` : hint, 'error')
      } else if (unavailable) message(t.unavailable, 'error')
      else if (link) message(`${t.missing} “${current.content.slice(link.from, link.to)}”.`, 'error')
      else message(t.noSymbol, 'error')
    } catch (error) {
      if (!controller.signal.aborted) message(describe(error), 'error')
    } finally {
      if (request === controller) request = undefined
    }
  }

  const move = (from: Place[], to: Place[]) => {
    const place = from.pop()
    if (!place) return
    remember(to)
    show(place, false)
  }
  button('back').onclick = () => move(back, forward)
  button('forward').onclick = () => move(forward, back)
  button('origin').onclick = () => {
    remember(forward)
    while (back.length && back.at(-1)?.preview) {
      forward.push(back.pop()!)
    }
    show(back.pop() ?? { anchor: 0, head: 0, top: 0, left: 0, highlight: null }, false)
  }
  button('path').onclick = async () => {
    const name = preview?.path ?? path ?? file.name
    try {
      await host.writeClipboard(name)
      if (active) message(t.copied, 'copied')
    } catch {
      if (active) message(t.copyFailed, 'error')
    }
  }
  button('direct').onclick = () => {
    direct = !direct
    savePreferences()
    button('direct').setAttribute('aria-pressed', String(direct))
    message()
    view.focus()
  }
  button('wrap').onclick = () => {
    wrap = !wrap
    savePreferences()
    button('wrap').setAttribute('aria-pressed', String(wrap))
    view.dispatch({ effects: wrapping.reconfigure(wrapLines(wrap)) })
    view.focus()
  }
  button('search').onclick = () => {
    openSearchPanel(view)
  }
  button('lsp').onclick = () => {
    if (!hasService || !root || root !== directory) return
    cancel()
    if (useServer) {
      useServer = false
      toolbar()
      view.focus()
      return
    }
    trust.returnValue = 'cancel'
    element('trust-root').textContent = root
    trust.showModal()
  }
  // The host's sandbox blocks form submissions, including method="dialog".
  button('reject').onclick = () => trust.close('cancel')
  button('accept').onclick = () => trust.close('enable')
  trust.onclose = () => {
    if (!active) return
    useServer = !!(hasService && trust.returnValue === 'enable' && root && root === directory)
    toolbar()
    view.focus()
  }
  button('go').onclick = () => void jump()
  button('close').onclick = () => {
    cancel()
    view.focus()
  }

  function keyboard(e: KeyboardEvent) {
    if (trust.open) return
    if (e.key === 'F12') void jump()
    else if (e.altKey && e.key === 'ArrowLeft') move(back, forward)
    else if (e.altKey && e.key === 'ArrowRight') move(forward, back)
    else if (e.key === 'Escape' && (!choices.hidden || request)) {
      cancel()
      view.focus()
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  window.addEventListener('keydown', keyboard, true)
  toolbar()
  void indexDocument()

  return {
    draft,
    refresh() {
      view.dispatch({
        effects: [phrases.reconfigure(translation(es)), wrapping.reconfigure(wrapLines(wrap))],
      })
      toolbar()
      if (!request && status.dataset.kind !== 'error') message()
    },
    setDirectory(next: string | null) {
      if (!root && next) {
        root = next
        path = projectFile(file.path, root)
        if (original && path) original.path = path
      }
      if (next !== root) {
        useServer = false
        if (trust.open) trust.close('cancel')
        cancel()
        back.length = forward.length = 0
        if (preview) show({ anchor: 0, head: 0, top: 0, left: 0, highlight: null }, false)
        message(t.directory, 'error')
      }
      toolbar()
    },
    dispose() {
      active = false
      trust.onclose = null
      if (trust.open) trust.close('cancel')
      cancel()
      clearTimeout(scheduled)
      clearTimeout(dismiss)
      window.removeEventListener('keydown', keyboard, true)
      analyzer.dispose()
      view.destroy()
    },
  }
}

host.onReady((ctx) => {
  applyHostReady(ctx, document.documentElement)
  es = /^es\b/i.test(ctx.locale)
  t = labels(es)
  deviceStorage = ctx.features?.deviceStorage === true
  serviceBytes = ctx.features?.serviceBytes === true
  void loadPreferences()
  document.documentElement.lang = es ? 'es' : 'en'
  for (const id of [
    'back',
    'forward',
    'origin',
    'go',
    'path',
    'direct',
    'lsp',
    'wrap',
    'close',
    'search',
  ] as const) {
    button(id).title = t[id]
    button(id).setAttribute('aria-label', t[id])
    button(id).querySelector('svg')?.setAttribute('aria-hidden', 'true')
  }
  element('readonly').textContent = t.readonly
  element('trust-title').textContent = t.trust
  element('trust-text').textContent = t.warning
  button('accept').textContent = t.enable
  button('reject').textContent = t.reject
  choices.querySelector('strong')!.textContent = t.choose
  session?.refresh()
})
host.onDirectory((next) => {
  directory = next
  session?.setDirectory(next)
})
host.onFileOpen((file) => {
  session?.dispose()
  session = undefined
  if (file.encoding !== 'text') return host.reportFileUnsupported()
  session = openFile(file)
})
host.onFileSnapshot((purpose) => {
  if (!session) throw new Error('No open document')
  return session.draft.snapshot(purpose === 'save')
})
host.onFileSaved((version) => {
  if (session) host.reportFileChange(session.draft.savedVersion(version))
})
window.addEventListener(
  'pagehide',
  () => {
    session?.dispose()
    host.dispose()
  },
  { once: true },
)
