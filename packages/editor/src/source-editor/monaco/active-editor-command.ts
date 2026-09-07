import type { InsertMarkupCommand } from '@tylina/editor-host/editor-commands'
import type { SourceCommandPlan } from '@tylina/document-intelligence'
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
  getPosition?(): MonacoPosition | null
  getScrolledVisiblePosition?(position: MonacoPosition): {
    left: number
    top: number
    height: number
  } | null
  getDomNode?(): HTMLElement | null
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
  hasPendingComposition?(): boolean
  surface: 'source' | 'preamble' | 'lens'
  getFilePath?(): string
}

export interface ActiveMonacoCommandSelection {
  surface: MonacoCommandTargetMetadata['surface']
  filePath: string | null
  value: string
  start: number
  end: number
}

export interface ActiveMonacoCaretViewportRect {
  surface: MonacoCommandTargetMetadata['surface']
  left: number
  top: number
  right: number
  bottom: number
}

export interface ActiveMonacoTextEdit {
  surface: MonacoCommandTargetMetadata['surface']
  expectedValue: string
  /** Captured editor selection used to reject stale tool actions. */
  selection: { start: number; end: number }
  /** Actual provider-planned replacement; defaults to `selection`. */
  editRange?: { start: number; end: number }
  text: string
  source: string
  afterSelection?: { start: number; end: number }
  focus?: boolean
}

export interface MonacoCommandTargetHandle {
  activate(): void
  dispose(): void
}

const targets: MonacoCommandTarget[] = []
let activeTarget: MonacoCommandTarget | null = null

export function hasPendingMonacoComposition(): boolean {
  return targets.some((target) => target.metadata?.hasPendingComposition?.() === true)
}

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

export function readActiveMonacoCaretViewportRect(): ActiveMonacoCaretViewportRect | null {
  const editor = activeTarget?.editor
  const metadata = activeTarget?.metadata
  const position = editor?.getPosition?.()
  const visiblePosition = position ? editor?.getScrolledVisiblePosition?.(position) : null
  const editorNode = editor?.getDomNode?.()
  if (!metadata || !visiblePosition || !editorNode) return null
  const editorRect = editorNode.getBoundingClientRect()
  const left = editorRect.left + visiblePosition.left
  const top = editorRect.top + visiblePosition.top
  return {
    surface: metadata.surface,
    left,
    top,
    right: left + 2,
    bottom: top + visiblePosition.height
  }
}

export function formatActiveMonacoEditor(): boolean {
  const action = activeTarget?.editor.getAction('editor.action.formatDocument')
  if (!action) return false
  void action.run()
  return true
}

export function runActiveMonacoEditorHistory(direction: 'undo' | 'redo'): boolean {
  return runActiveMonacoEditorAction(direction)
}

export function showFindInActiveMonacoEditor(): boolean {
  return runActiveMonacoEditorAction('actions.find')
}

export function selectAllInActiveMonacoEditor(): boolean {
  return runActiveMonacoEditorAction('editor.action.selectAll')
}

export function moveFindInActiveMonacoEditor(
  direction: 'next' | 'previous'
): boolean {
  return runActiveMonacoEditorAction(
    direction === 'next'
      ? 'editor.action.nextMatchFindAction'
      : 'editor.action.previousMatchFindAction'
  )
}

function runActiveMonacoEditorAction(actionId: string): boolean {
  const action = activeTarget?.editor.getAction(actionId)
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

export function applySourceCommandPlanToActiveMonacoEditor({
  surface,
  expectedValue,
  plan
}: {
  surface: MonacoCommandTargetMetadata['surface']
  expectedValue: string
  plan: SourceCommandPlan
}): boolean {
  const editor = activeTarget?.editor
  const metadata = activeTarget?.metadata
  const model = editor?.getModel?.()
  if (
    metadata?.surface !== surface ||
    !editor ||
    !model ||
    !editor.executeEdits ||
    !editor.setSelection ||
    model.getValue() !== expectedValue ||
    !isValidSourceCommandPlan(plan, expectedValue.length)
  ) {
    return false
  }

  const edits = plan.edits.map((edit) => {
    const start = model.getPositionAt(edit.startOffset)
    const end = model.getPositionAt(edit.endOffset)
    return {
      range: {
        startLineNumber: start.lineNumber,
        startColumn: start.column,
        endLineNumber: end.lineNumber,
        endColumn: end.column
      },
      text: edit.replacement,
      forceMoveMarkers: true
    }
  })
  editor.pushUndoStop?.()
  if (!editor.executeEdits('tylina.source-command', edits)) return false

  const selectionStart = model.getPositionAt(plan.selectionStartOffset)
  const selectionEnd = model.getPositionAt(plan.selectionEndOffset)
  editor.setSelection({
    startLineNumber: selectionStart.lineNumber,
    startColumn: selectionStart.column,
    endLineNumber: selectionEnd.lineNumber,
    endColumn: selectionEnd.column
  })
  editor.pushUndoStop?.()
  editor.focus()
  return true
}

export function applyTextEditToActiveMonacoEditor({
  surface,
  expectedValue,
  selection,
  editRange = selection,
  text,
  source,
  afterSelection,
  focus = false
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

  if (
    editRange.start < 0 ||
    editRange.end < editRange.start ||
    editRange.end > expectedValue.length
  ) {
    return null
  }
  const resultingLength = expectedValue.length - (editRange.end - editRange.start) + text.length
  const nextSelection = afterSelection ?? {
    start: editRange.start + text.length,
    end: editRange.start + text.length
  }
  if (
    nextSelection.start < 0 ||
    nextSelection.end < nextSelection.start ||
    nextSelection.end > resultingLength
  ) {
    return null
  }

  const startPosition = model.getPositionAt(editRange.start)
  const endPosition = model.getPositionAt(editRange.end)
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

  const nextStart = model.getPositionAt(nextSelection.start)
  const nextEnd = model.getPositionAt(nextSelection.end)
  editor.setSelection({
    startLineNumber: nextStart.lineNumber,
    startColumn: nextStart.column,
    endLineNumber: nextEnd.lineNumber,
    endColumn: nextEnd.column
  })
  editor.pushUndoStop?.()
  if (focus) editor.focus()
  return {
    value:
      expectedValue.slice(0, editRange.start) +
      text +
      expectedValue.slice(editRange.end),
    selection: nextSelection
  }
}

export function selectActiveMonacoEditorRange({
  surface,
  expectedValue,
  selection,
  focus = false
}: {
  surface: MonacoCommandTargetMetadata['surface']
  expectedValue: string
  selection: { start: number; end: number }
  focus?: boolean
}): boolean {
  const editor = activeTarget?.editor
  const metadata = activeTarget?.metadata
  const model = editor?.getModel?.()
  if (
    metadata?.surface !== surface ||
    !editor ||
    !model ||
    !editor.setSelection ||
    model.getValue() !== expectedValue ||
    selection.start < 0 ||
    selection.end < selection.start ||
    selection.end > expectedValue.length
  ) return false

  const start = model.getPositionAt(selection.start)
  const end = model.getPositionAt(selection.end)
  editor.setSelection({
    startLineNumber: start.lineNumber,
    startColumn: start.column,
    endLineNumber: end.lineNumber,
    endColumn: end.column
  })
  if (focus) editor.focus()
  return true
}

function isValidSourceCommandPlan(plan: SourceCommandPlan, sourceLength: number): boolean {
  if (
    plan.selectionStartOffset < 0 ||
    plan.selectionEndOffset < plan.selectionStartOffset
  ) return false

  let previousEnd = -1
  let resultingLength = sourceLength
  const edits = [...plan.edits].sort((left, right) => left.startOffset - right.startOffset)
  for (const edit of edits) {
    if (
      edit.startOffset < 0 ||
      edit.endOffset < edit.startOffset ||
      edit.endOffset > sourceLength ||
      edit.startOffset < previousEnd
    ) return false
    previousEnd = edit.endOffset
    resultingLength += edit.replacement.length - (edit.endOffset - edit.startOffset)
  }
  return plan.selectionEndOffset <= resultingLength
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
