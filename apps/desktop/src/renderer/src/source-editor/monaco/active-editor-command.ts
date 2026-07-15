import type { InsertMarkupCommand } from '../../../../shared/editor-commands'
import { createInsertMenuEdit } from '../../editor/insert-menu'

interface MonacoPosition {
  lineNumber: number
  column: number
}

interface MonacoSelection {
  getStartPosition(): MonacoPosition
  getEndPosition(): MonacoPosition
}

interface MonacoCommandModel {
  getValue(): string
  getOffsetAt(position: MonacoPosition): number
  getPositionAt(offset: number): MonacoPosition
}

interface MonacoCommandEditor {
  getAction(id: string): { run(): unknown } | null
  focus(): void
  getModel?(): MonacoCommandModel | null
  getSelection?(): MonacoSelection | null
  pushUndoStop?(): boolean
  executeEdits?(
    source: string,
    edits: Array<{
      range: {
        startLineNumber: number
        startColumn: number
        endLineNumber: number
        endColumn: number
      }
      text: string
      forceMoveMarkers: boolean
    }>
  ): boolean
  setSelection?(selection: {
    startLineNumber: number
    startColumn: number
    endLineNumber: number
    endColumn: number
  }): void
}

interface MonacoCommandTarget {
  editor: MonacoCommandEditor
  metadata: MonacoCommandTargetMetadata | null
}

export interface MonacoCommandTargetMetadata {
  surface: 'source' | 'prefix' | 'lens'
  getFilePath?(): string
}

export interface ActiveMonacoCommandSelection {
  surface: MonacoCommandTargetMetadata['surface']
  filePath: string | null
  value: string
  start: number
  end: number
}

export interface ActiveMonacoTextEdit {
  surface: MonacoCommandTargetMetadata['surface']
  expectedValue: string
  selection: { start: number; end: number }
  text: string
  source: string
}

export interface MonacoCommandTargetHandle {
  activate(): void
  dispose(): void
}

const targets: MonacoCommandTarget[] = []
let activeTarget: MonacoCommandTarget | null = null

export function registerMonacoCommandTarget(
  editor: MonacoCommandEditor,
  metadata: MonacoCommandTargetMetadata | null = null
): MonacoCommandTargetHandle {
  const target = { editor, metadata }
  targets.push(target)
  activeTarget ??= target

  return {
    activate() {
      activeTarget = target
    },
    dispose() {
      const index = targets.indexOf(target)
      if (index >= 0) targets.splice(index, 1)
      if (activeTarget === target) activeTarget = targets.at(-1) ?? null
    }
  }
}

export function readActiveMonacoCommandSelection(): ActiveMonacoCommandSelection | null {
  const editor = activeTarget?.editor
  const metadata = activeTarget?.metadata
  const model = editor?.getModel?.()
  const selection = editor?.getSelection?.()
  if (!metadata || !model || !selection) return null
  return {
    surface: metadata.surface,
    filePath: metadata.getFilePath?.() ?? null,
    value: model.getValue(),
    start: model.getOffsetAt(selection.getStartPosition()),
    end: model.getOffsetAt(selection.getEndPosition())
  }
}

export function formatActiveMonacoEditor(): boolean {
  const action = activeTarget?.editor.getAction('editor.action.formatDocument')
  if (!action) return false
  void action.run()
  return true
}

export function insertIntoActiveMonacoEditor(command: InsertMarkupCommand): boolean {
  const editor = activeTarget?.editor
  const model = editor?.getModel?.()
  const selection = editor?.getSelection?.()
  if (
    !editor ||
    !model ||
    !selection ||
    !editor.executeEdits ||
    !editor.setSelection
  ) {
    return false
  }

  const startPosition = selection.getStartPosition()
  const endPosition = selection.getEndPosition()
  const edit = createInsertMenuEdit({
    command,
    source: model.getValue(),
    start: model.getOffsetAt(startPosition),
    end: model.getOffsetAt(endPosition)
  })
  editor.pushUndoStop?.()
  const applied = editor.executeEdits('tylina.insert-markup', [{
    range: {
      startLineNumber: startPosition.lineNumber,
      startColumn: startPosition.column,
      endLineNumber: endPosition.lineNumber,
      endColumn: endPosition.column
    },
    text: edit.replacement,
    forceMoveMarkers: true
  }])
  if (!applied) return false

  const nextStart = model.getPositionAt(edit.selectionStart)
  const nextEnd = model.getPositionAt(edit.selectionEnd)
  editor.setSelection({
    startLineNumber: nextStart.lineNumber,
    startColumn: nextStart.column,
    endLineNumber: nextEnd.lineNumber,
    endColumn: nextEnd.column
  })
  editor.pushUndoStop?.()
  editor.focus()
  return true
}

export function applyTextEditToActiveMonacoEditor({
  surface,
  expectedValue,
  selection,
  text,
  source
}: ActiveMonacoTextEdit): {
  value: string
  selection: { start: number; end: number }
} | null {
  const editor = activeTarget?.editor
  const metadata = activeTarget?.metadata
  const model = editor?.getModel?.()
  const currentSelection = editor?.getSelection?.()
  if (
    metadata?.surface !== surface ||
    !editor ||
    !model ||
    !currentSelection ||
    !editor.executeEdits ||
    !editor.setSelection ||
    model.getValue() !== expectedValue
  ) {
    return null
  }

  const currentStart = model.getOffsetAt(currentSelection.getStartPosition())
  const currentEnd = model.getOffsetAt(currentSelection.getEndPosition())
  if (currentStart !== selection.start || currentEnd !== selection.end) {
    return null
  }

  const startPosition = model.getPositionAt(selection.start)
  const endPosition = model.getPositionAt(selection.end)
  editor.pushUndoStop?.()
  const applied = editor.executeEdits(`tylina.${source}`, [{
    range: {
      startLineNumber: startPosition.lineNumber,
      startColumn: startPosition.column,
      endLineNumber: endPosition.lineNumber,
      endColumn: endPosition.column
    },
    text,
    forceMoveMarkers: true
  }])
  if (!applied) {
    return null
  }

  const nextOffset = selection.start + text.length
  const nextPosition = model.getPositionAt(nextOffset)
  editor.setSelection({
    startLineNumber: nextPosition.lineNumber,
    startColumn: nextPosition.column,
    endLineNumber: nextPosition.lineNumber,
    endColumn: nextPosition.column
  })
  editor.pushUndoStop?.()
  return {
    value:
      expectedValue.slice(0, selection.start) +
      text +
      expectedValue.slice(selection.end),
    selection: { start: nextOffset, end: nextOffset }
  }
}

export function focusActiveMonacoEditor(): boolean {
  if (!activeTarget) return false
  activeTarget.editor.focus()
  return true
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    targets.length = 0
    activeTarget = null
  })
}
