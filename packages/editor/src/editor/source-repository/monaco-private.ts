import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { createMonacoHistoryRanges, type MonacoHistoryTextChange } from './monaco-history-ranges'

// Monaco does not publish declarations for these modules. They are intentionally
// confined to this pinned-version adapter and covered by renderer contract tests.
// @ts-expect-error -- private Monaco 0.55.1 module
import { IBulkEditService as MonacoBulkEditServiceId } from 'monaco-editor/esm/vs/editor/browser/services/bulkEditService.js'
// @ts-expect-error -- private Monaco 0.55.1 module
import { MultiModelEditStackElement as MonacoMultiModelEditStackElement, SingleModelEditStackElement as MonacoSingleModelEditStackElement } from 'monaco-editor/esm/vs/editor/common/model/editStack.js'
// @ts-expect-error -- private Monaco 0.55.1 module
import { StandaloneServices as MonacoStandaloneServices } from 'monaco-editor/esm/vs/editor/standalone/browser/standaloneServices.js'
// @ts-expect-error -- private Monaco 0.55.1 module
import { IUndoRedoService as MonacoUndoRedoServiceId } from 'monaco-editor/esm/vs/platform/undoRedo/common/undoRedo.js'
// @ts-expect-error -- private Monaco 0.55.1 module
import { IEditorWorkerService as MonacoEditorWorkerServiceId } from 'monaco-editor/esm/vs/editor/common/services/editorWorker.js'
// @ts-expect-error -- private Monaco 0.55.1 module
import { TextChange as MonacoTextChange } from 'monaco-editor/esm/vs/editor/common/core/textChange.js'

export function createMonacoWholeTextChange(before: string, after: string): unknown {
  return new MonacoTextChange(0, before, 0, after)
}

/** Opt in to the pinned text-buffer patch before initial source admission. */
export function preserveMonacoSourceLineEndings(model: monaco.editor.ITextModel): void {
  const target = model as monaco.editor.ITextModel & {
    _buffer: { preserveLineEndings?: () => void }
    _applyUndo: HistoryApplication
    _applyRedo: HistoryApplication
    _applyUndoRedoEdits(edits: monaco.editor.IIdentifiedSingleEditOperation[], eol: monaco.editor.EndOfLineSequence,
      undoing: boolean, redoing: boolean, version: number, selections: monaco.Selection[] | null): void
  }
  if (typeof target._buffer.preserveLineEndings !== 'function') {
    throw new Error('Pinned Monaco text buffer does not support lossless source admission')
  }
  target._buffer.preserveLineEndings()
  target._applyUndo = (changes, eol, version, selections) => {
    target._applyUndoRedoEdits(createMonacoHistoryRanges(model, changes, true), eol, true, false, version, selections)
  }
  target._applyRedo = (changes, eol, version, selections) => {
    target._applyUndoRedoEdits(createMonacoHistoryRanges(model, changes, false), eol, false, true, version, selections)
  }
}

type HistoryApplication = (changes: MonacoHistoryTextChange[], eol: monaco.editor.EndOfLineSequence,
  version: number, selections: monaco.Selection[] | null) => void

/** Pinned 0.55.1 merges text + EOL undo events into overlapping edits. Separate EOL before the history text event. */
export function applyMonacoHistorySnapshot(model: monaco.editor.ITextModel, snapshot: {
  text: string; eol: string; alternativeVersion: number; selections: monaco.Selection[] | null
}, direction: 'undo' | 'redo'): void {
  const target = model as monaco.editor.ITextModel & {
    _applyUndoRedoEdits(edits: Array<{ range: monaco.Range; text: string }>, eol: monaco.editor.EndOfLineSequence,
      undoing: boolean, redoing: boolean, alternativeVersion: number, selections: monaco.Selection[] | null): void
  }
  const eol = snapshot.eol === '\r\n' ? monaco.editor.EndOfLineSequence.CRLF : monaco.editor.EndOfLineSequence.LF
  target.setEOL(eol)
  target._applyUndoRedoEdits([{ range: target.getFullModelRange(), text: snapshot.text }], eol,
    direction === 'undo', direction === 'redo', snapshot.alternativeVersion, snapshot.selections)
}

export function computeMinimalMonacoTextEdits(
  resource: monaco.Uri,
  edits: monaco.languages.TextEdit[]
): Promise<monaco.languages.TextEdit[] | undefined> {
  return MonacoStandaloneServices.get(MonacoEditorWorkerServiceId).computeMoreMinimalEdits(resource, edits)
}

export interface MonacoPrivateBulkEditResult {
  ariaSummary: string
  isApplied: boolean
}

export interface MonacoPrivateBulkEditService {
  hasPreviewHandler(): boolean
  apply(edits: unknown, options?: unknown): Promise<MonacoPrivateBulkEditResult>
}

export interface MonacoPrivateEditStackElement {
  close(): void
  open(): void
  canAppend(model: monaco.editor.ITextModel): boolean
}

export interface MonacoPrivateSingleModelEditStackElement
  extends MonacoPrivateEditStackElement {
  append(
    model: monaco.editor.ITextModel,
    textChanges: readonly unknown[],
    afterEol: number,
    afterVersionId: number,
    afterCursorState: readonly monaco.Selection[] | null
  ): void
  undo(): void
}

export interface MonacoPrivateMultiModelEditStackElement
  extends MonacoPrivateEditStackElement {
  readonly type: 1
  readonly resources: readonly monaco.Uri[]
  readonly label: string
  readonly code: string
  split?: (() => readonly MonacoPrivateSingleModelEditStackElement[]) | undefined
  undo(): void
  redo(): void
}

export interface MonacoPrivateUndoRedoElements {
  past: unknown[]
  future: unknown[]
}

export interface MonacoPrivateUndoRedoService {
  pushElement(element: MonacoPrivateMultiModelEditStackElement): void
  getLastElement(resource: monaco.Uri): unknown | null
  getElements(resource: monaco.Uri): MonacoPrivateUndoRedoElements
  canUndo(resource: monaco.Uri): boolean
  canRedo(resource: monaco.Uri): boolean
  undo(resource: monaco.Uri): void | Promise<void>
  redo(resource: monaco.Uri): void | Promise<void>
  removeElements(resource: monaco.Uri): void
}

interface MonacoPrivateCodeEditorWithHiddenAreas {
  setHiddenAreas(
    ranges: readonly monaco.Range[],
    source?: unknown,
    forceUpdate?: boolean
  ): void
}

export function getMonacoUndoRedoService(): MonacoPrivateUndoRedoService {
  return MonacoStandaloneServices.get(
    MonacoUndoRedoServiceId
  ) as MonacoPrivateUndoRedoService
}

export function getMonacoBulkEditService(): MonacoPrivateBulkEditService {
  return MonacoStandaloneServices.get(
    MonacoBulkEditServiceId
  ) as MonacoPrivateBulkEditService
}

export function initializeMonacoStandaloneServices(
  bulkEditService: MonacoPrivateBulkEditService
): void {
  MonacoStandaloneServices.initialize({
    [MonacoBulkEditServiceId.toString()]: bulkEditService
  })
}

export function setMonacoHiddenAreas(
  editor: monaco.editor.IStandaloneCodeEditor,
  ranges: readonly monaco.Range[]
): void {
  const privateEditor = editor as unknown as Partial<MonacoPrivateCodeEditorWithHiddenAreas>
  if (typeof privateEditor.setHiddenAreas !== 'function') {
    throw new Error('Pinned Monaco editor does not expose setHiddenAreas')
  }
  privateEditor.setHiddenAreas(ranges, undefined, true)
}

export function createMonacoSingleModelEditStackElement({
  label,
  code,
  model,
  beforeCursorState
}: {
  label: string
  code: string
  model: monaco.editor.ITextModel
  beforeCursorState: readonly monaco.Selection[] | null
}): MonacoPrivateSingleModelEditStackElement {
  return new MonacoSingleModelEditStackElement(
    label,
    code,
    model,
    beforeCursorState
  ) as MonacoPrivateSingleModelEditStackElement
}

export function createMonacoMultiModelEditStackElement({
  label,
  code,
  elements
}: {
  label: string
  code: string
  elements: readonly MonacoPrivateSingleModelEditStackElement[]
}): MonacoPrivateMultiModelEditStackElement {
  return new MonacoMultiModelEditStackElement(
    label,
    code,
    elements
  ) as MonacoPrivateMultiModelEditStackElement
}
