import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { php } from '@codemirror/lang-php'
import { javascript } from '@codemirror/lang-javascript'
import { python } from '@codemirror/lang-python'
import { java } from '@codemirror/lang-java'
import { csharp } from '@replit/codemirror-lang-csharp'
import { go } from '@codemirror/lang-go'
import { rust } from '@codemirror/lang-rust'
import { vue } from '@codemirror/lang-vue'
import { languageFor, displayName } from './languages.ts'
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
  syntaxTree,
} from '@codemirror/language'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, Prec, StateEffect, StateField, type Text } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { linkAt, type Link, type Span } from './symbols.ts'

const highlighting = HighlightStyle.define([
  {
    tag: [t.keyword, t.modifier, t.controlKeyword, t.definitionKeyword, t.processingInstruction],
    color: 'var(--oc-syntax-keyword, var(--accent))',
  },
  { tag: [t.string, t.regexp], color: 'var(--oc-syntax-string, #23844d)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--oc-syntax-number, #b45b34)' },
  {
    tag: [t.typeName, t.className, t.namespace, t.attributeName],
    color: 'var(--oc-syntax-type, var(--accent))',
  },
  {
    tag: [t.variableName, t.propertyName, t.special(t.variableName)],
    color: 'var(--oc-syntax-variable, var(--fg))',
  },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))],
    color: 'var(--oc-syntax-function, var(--accent))',
    fontWeight: '600',
  },
  { tag: t.comment, color: 'var(--oc-syntax-comment, var(--muted))', fontStyle: 'italic' },
  { tag: t.operator, color: 'var(--oc-syntax-operator, var(--muted))' },
])

export const mark = StateEffect.define<Span | null>()
const hover = StateEffect.define<Span | null>()

function decorationField(effect: typeof mark, highlightLine: boolean) {
  return StateField.define({
    create: () => Decoration.none,
    update(value, transaction) {
      if (transaction.docChanged) return Decoration.none
      for (const change of transaction.effects) {
        if (!change.is(effect)) continue
        if (!change.value) return Decoration.none
        const { from, to } = change.value
        const ranges = [
          Decoration.mark({ class: highlightLine ? 'cm-definition' : 'cm-link' }).range(from, to),
        ]
        if (highlightLine)
          ranges.unshift(
            Decoration.line({ class: 'cm-definition-line' }).range(transaction.newDoc.lineAt(from).from),
          )
        return Decoration.set(ranges, true)
      }
      return value
    },
    provide: (f) => EditorView.decorations.from(f),
  })
}

type Actions = {
  links: () => Link[]
  direct: () => boolean
  lsp: () => boolean
  jump: (pos: number) => void
  updated: (state: EditorState, changed: boolean) => void
}

// posAtCoords returns the closest position even over empty space. Require a
// hit in the actual token so clicks next to a call still place the cursor.
function hit(view: EditorView, event: MouseEvent, actions: Actions) {
  const x = event.clientX,
    y = event.clientY
  const pos = view.posAtCoords({ x, y })
  if (pos == null) return
  let link: Span | undefined = linkAt(actions.links(), pos)
  if (!link && actions.lsp()) {
    // Let the server handle references the local type inference missed.
    const word = view.state.wordAt(pos)
    if (word) {
      const token = syntaxTree(view.state).resolveInner(word.from, 1)
      if (
        /Identifier|Name|Variable|Definition/.test(token.name) &&
        !/Comment|Literal|String/.test(token.name)
      )
        link = { from: word.from, to: word.to }
    }
  }
  if (!link) return
  const start = view.coordsAtPos(link.from, 1)
  const end = view.coordsAtPos(link.to, -1)
  if (!start || !end || (y < start.bottom && x < start.left) || (y > end.top && x > end.right)) return
  return link
}

export const wrapping = new Compartment()
export const phrases = new Compartment()

// A new phrase dictionary makes CodeMirror rebuild the view and drop the
// scroll effect dispatched with a jump. Keep both dictionaries stable.
const english = {}
const spanish = {
  Find: 'Buscar',
  Replace: 'Reemplazar',
  next: 'siguiente',
  previous: 'anterior',
  all: 'todos',
  'match case': 'mayúsculas',
  'by word': 'palabra',
  regexp: 'expresión regular',
  replace: 'reemplazar',
  'replace all': 'reemplazar todo',
  close: 'cerrar',
  'Go to line': 'Ir a la línea',
  go: 'ir',
  'Fold line': 'Plegar línea',
  'Unfold line': 'Desplegar línea',
}
export const translation = (es: boolean) => EditorState.phrases.of(es ? spanish : english)
export const wrapLines = (wrap: boolean) => (wrap ? EditorView.lineWrapping : [])

function mode(path: string) {
  switch (languageFor(path)) {
    case 'php':
      return php({ baseLanguage: null })
    case 'javascript':
    case 'javascriptreact':
      return javascript({ jsx: true })
    case 'typescript':
      return javascript({ typescript: true })
    case 'typescriptreact':
      return javascript({ typescript: true, jsx: true })
    case 'vue':
      return vue()
    case 'python':
      return python()
    case 'java':
      return java()
    case 'csharp':
      return csharp()
    case 'go':
      return go()
    case 'rust':
      return rust()
    default:
      return []
  }
}

export function editorState(
  doc: string | Text,
  readOnly: boolean,
  wrap: boolean,
  es: boolean,
  actions: Actions,
  path: string,
) {
  let hovered: Span | undefined
  let pressed: { from: number; x: number; y: number } | null = null
  let last: MouseEvent | undefined
  const show = (view: EditorView, value?: Span) => {
    if (hovered?.from === value?.from && hovered?.to === value?.to) return
    hovered = value
    view.dispatch({ effects: hover.of(value ?? null) })
  }
  const enabled = (e: MouseEvent | KeyboardEvent) =>
    !e.shiftKey && !e.altKey && (actions.direct() || e.ctrlKey || e.metaKey)
  const handlers = EditorView.domEventHandlers({
    mousemove(e, view) {
      last = e
      show(view, enabled(e) && !e.buttons ? hit(view, e, actions) : undefined)
    },
    mouseleave(_, view) {
      last = undefined
      show(view)
    },
    keydown(e, view) {
      if (last && (e.key === 'Control' || e.key === 'Meta')) show(view, hit(view, last, actions))
    },
    keyup(e, view) {
      if (!enabled(e)) show(view)
    },
    blur(_, view) {
      last = undefined
      show(view)
    },
    mousedown(e, view) {
      pressed = null
      if (e.button !== 0 || !enabled(e)) return
      const link = hit(view, e, actions)
      if (!link) return
      pressed = { from: link.from, x: e.clientX, y: e.clientY }
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        return true
      }
    },
    click(e, view) {
      const down = pressed
      pressed = null
      if (!down || e.button !== 0 || !enabled(e) || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5)
        return
      const link = hit(view, e, actions)
      if (link?.from !== down.from) return
      e.preventDefault()
      show(view)
      actions.jump(link.from)
      return true
    },
  })
  return EditorState.create({
    doc,
    extensions: [
      EditorState.readOnly.of(readOnly),
      EditorView.editable.of(!readOnly),
      EditorView.contentAttributes.of({
        tabindex: '0',
        'aria-label': displayName(path),
        spellcheck: 'false',
      }),
      EditorState.tabSize.of(4),
      indentUnit.of('    '),
      indentOnInput(),
      lineNumbers(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      foldGutter(),
      bracketMatching(),
      closeBrackets(),
      history(),
      search({ top: true }),
      highlightSelectionMatches(),
      mode(path),
      syntaxHighlighting(highlighting),
      wrapping.of(wrapLines(wrap)),
      phrases.of(translation(es)),
      decorationField(mark, true),
      decorationField(hover, false),
      Prec.highest(handlers),
      keymap.of([
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap,
        ...foldKeymap,
        indentWithTab,
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) hovered = undefined
        actions.updated(update.state, update.docChanged)
      }),
    ],
  })
}
