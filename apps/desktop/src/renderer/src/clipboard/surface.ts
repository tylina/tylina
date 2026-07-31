import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import {
  createSelectedWorkspaceSourceText,
  type EditorState
} from '../editor/state'
import {
  applyTextEditToActiveMonacoEditor,
  readActiveMonacoCommandSelection,
  type ActiveMonacoCommandSelection
} from '../source-editor/monaco/active-editor-command'
import type { ClipboardPasteSurface as ClipboardSurface } from './document-paste-target'

export interface EditorClipboardSelection {
  surface: ClipboardSurface
  text: string
  plainText?: string
  monaco?: ActiveMonacoCommandSelection
}

export function clipboardSurfaceForTarget(
  target: EventTarget | null
): ClipboardSurface | null {
  if (!(target instanceof Element)) return null
  if (target.closest('.sourceLens')) return 'lens'
  if (target.closest('.documentPreambleArea')) return 'preamble'
  if (target.closest('.sourcePaneShell')) return 'source'
  if (target.closest('.documentSurface')) return 'document'
  return null
}

export function activeClipboardSurface({
  state,
  hasActiveSourceLens
}: {
  state: EditorState
  hasActiveSourceLens: boolean
}): ClipboardSurface {
  const monaco = readActiveMonacoCommandSelection()
  if (hasActiveSourceLens && monaco?.surface === 'lens') return 'lens'
  if (state.activeEditingSurface === 'source' || state.activeEditingSurface === 'preamble') {
    return state.activeEditingSurface
  }
  return 'document'
}

export function readClipboardSelection({
  surface,
  state
}: {
  surface: ClipboardSurface
  state: EditorState
}): EditorClipboardSelection | null {
  if (surface === 'document') {
    const text = createSelectedWorkspaceSourceText({
      workspace: state.workspace,
      selectedSourceRange: state.selectedSourceRange
    })
    if (!text || !state.selectedSourceRange) return null
    const plainText = state.selectedSourceRange.clipboardText
    return {
      surface,
      text,
      ...(plainText !== undefined ? { plainText } : {})
    }
  }

  const monaco = readActiveMonacoCommandSelection()
  if (!monaco || monaco.surface !== surface || monaco.start === monaco.end) return null
  return {
    surface,
    text: monaco.value.slice(monaco.start, monaco.end),
    monaco
  }
}

export function applyClipboardCut(
  selection: EditorClipboardSelection,
  cutDocumentSelection: () => boolean
): boolean {
  if (selection.surface === 'document') return cutDocumentSelection()
  if (!selection.monaco) return false
  return Boolean(applyTextEditToActiveMonacoEditor({
    surface: selection.monaco.surface,
    expectedValue: selection.monaco.value,
    selection: { start: selection.monaco.start, end: selection.monaco.end },
    text: '',
    source: 'clipboard-cut',
    focus: true
  }))
}

export function applyClipboardPaste({
  surface,
  text,
  state,
  sourceCommands
}: {
  surface: ClipboardSurface
  text: string
  state: EditorState
  sourceCommands: DocumentSourceCommands
}): boolean {
  if (surface === 'document') {
    return Boolean(state.selectedSourceRange && sourceCommands.paste(text))
  }

  const monaco = readActiveMonacoCommandSelection()
  if (!monaco || monaco.surface !== surface) return false
  return Boolean(applyTextEditToActiveMonacoEditor({
    surface: monaco.surface,
    expectedValue: monaco.value,
    selection: { start: monaco.start, end: monaco.end },
    text,
    source: 'clipboard-paste',
    afterSelection: { start: monaco.start, end: monaco.start + text.length },
    focus: true
  }))
}
