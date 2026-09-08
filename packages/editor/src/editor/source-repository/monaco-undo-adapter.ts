import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import {
  createMonacoMultiModelEditStackElement,
  createMonacoSingleModelEditStackElement,
  createMonacoWholeTextChange,
  applyMonacoHistorySnapshot,
  getMonacoUndoRedoService,
  type MonacoPrivateEditStackElement,
  type MonacoPrivateMultiModelEditStackElement,
  type MonacoPrivateSingleModelEditStackElement,
  type MonacoPrivateUndoRedoService
} from './monaco-private'
import type { WorkspaceTextEdit, WorkspaceTextSelection } from './types'

export interface MonacoAtomicModelEdit {
  model: monaco.editor.ITextModel
  edits: readonly WorkspaceTextEdit[]
  historyOnly?: boolean
  eol?: '\n' | '\r\n'
  beforeSelections?: readonly WorkspaceTextSelection[] | null
  afterSelections?: readonly WorkspaceTextSelection[] | null
}

export interface MonacoAtomicTextEdit {
  label: string
  code: string
  models: readonly MonacoAtomicModelEdit[]
  resources?: readonly monaco.Uri[]
  lifecycle?: MonacoAtomicLifecycle
}

export interface MonacoAtomicLifecycle {
  preflight(direction: 'undo' | 'redo'): string | null
  undo(): void
  redo(): void
}

export type MonacoAtomicApplyResult =
  | { status: 'applied'; element: object }
  | { status: 'noop' }
  | { status: 'invalid'; reason: string }

export type MonacoUndoRedoResult =
  | { status: 'applied' | 'noop' }
  | { status: 'conflict'; reason: string }

interface AtomicElementState {
  element: MonacoPrivateMultiModelEditStackElement
  models: readonly monaco.editor.ITextModel[]
  resources: readonly monaco.Uri[]
  beforeAlternativeVersions: ReadonlyMap<string, number>
  afterAlternativeVersions: ReadonlyMap<string, number>
  lifecycle: MonacoAtomicLifecycle | null
}

interface ClosedBoundary {
  element: MonacoPrivateEditStackElement
  reopenOnRollback: boolean
}

export class MonacoUndoAdapter {
  readonly #undoRedoService: MonacoPrivateUndoRedoService
  readonly #atomicElements = new WeakMap<object, AtomicElementState>()
  readonly #resourceHistory = new Map<string, monaco.Uri>()
  #busy = false

  constructor(undoRedoService = getMonacoUndoRedoService()) {
    this.#undoRedoService = undoRedoService
  }

  applyAtomicTextEdit(edit: MonacoAtomicTextEdit): MonacoAtomicApplyResult {
    if (this.#busy) {
      return { status: 'invalid', reason: 'Monaco undo adapter is busy' }
    }

    const validation = validateAtomicTextEdit(edit)
    if (validation) {
      return { status: 'invalid', reason: validation }
    }

    const effectiveModels = edit.models.filter(({ model, edits, historyOnly, eol }) =>
      historyOnly === true ||
      (eol !== undefined && model.getEOL() !== eol) ||
      edits.some(({ start, end, insert }) => model.getValue().slice(start, end) !== insert)
    )
    if (effectiveModels.length === 0 && !edit.resources?.length) {
      return { status: 'noop' }
    }

    this.#busy = true
    const boundaries: ClosedBoundary[] = []
    const singles: MonacoPrivateSingleModelEditStackElement[] = []
    const beforeAlternativeVersions = new Map<string, number>()
    const afterAlternativeVersions = new Map<string, number>()

    try {
      for (const { model } of effectiveModels) {
        const lastElement = this.#undoRedoService.getLastElement(model.uri)
        if (isPrivateEditStackElement(lastElement)) {
          const reopenOnRollback = lastElement.canAppend(model)
          lastElement.close()
          boundaries.push({ element: lastElement, reopenOnRollback })
        }
      }

      for (const modelEdit of effectiveModels) {
        const { model } = modelEdit
        const replacingEol = modelEdit.eol !== undefined && modelEdit.eol !== model.getEOL()
        const beforeText = replacingEol ? model.getValue() : null
        const beforeEol = model.getEOL()
        const beforeSelections = createMonacoSelections(model, modelEdit.beforeSelections)
        const resource = model.uri.toString()
        beforeAlternativeVersions.set(resource, model.getAlternativeVersionId())
        const single = createMonacoSingleModelEditStackElement({
          label: edit.label,
          code: edit.code,
          model,
          beforeCursorState: beforeSelections
        })
        const inverseOperations = model.applyEdits(
          createMonacoEditOperations(model, modelEdit.edits),
          true
        ) as Array<monaco.editor.IValidEditOperation & { textChange: unknown }>
        if (replacingEol) model.setEOL(modelEdit.eol === '\r\n' ? monaco.editor.EndOfLineSequence.CRLF : monaco.editor.EndOfLineSequence.LF)
        // EOL changes alter offsets throughout the file. Record exact before/after text
        // instead of retaining inverse offsets from the intermediate text buffer.
        const textChanges = beforeText !== null ? [createMonacoWholeTextChange(beforeText, model.getValue())] : inverseOperations
          .map((operation, index) => ({ index, textChange: operation.textChange }))
          .sort((left, right) => {
            const leftPosition = readTextChangePosition(left.textChange)
            const rightPosition = readTextChangePosition(right.textChange)
            return leftPosition === rightPosition
              ? left.index - right.index
              : leftPosition - rightPosition
          })
          .map(({ textChange }) => textChange)

        single.append(
          model,
          textChanges,
          model.getEOL() === '\n' ? 0 : 1,
          model.getAlternativeVersionId(),
          createMonacoSelections(model, modelEdit.afterSelections)
        )
        if (beforeText !== null) {
          const before = { text: beforeText, eol: beforeEol, alternativeVersion: beforeAlternativeVersions.get(resource)!,
            selections: beforeSelections }
          const after = { text: model.getValue(), eol: model.getEOL(), alternativeVersion: model.getAlternativeVersionId(),
            selections: createMonacoSelections(model, modelEdit.afterSelections) }
          Object.defineProperties(single, {
            undo: { value: () => applyMonacoHistorySnapshot(model, before, 'undo') },
            redo: { value: () => applyMonacoHistorySnapshot(model, after, 'redo') }
          })
        }
        singles.push(single)
        afterAlternativeVersions.set(resource, model.getAlternativeVersionId())
      }

      const element = createMonacoMultiModelEditStackElement({
        label: edit.label,
        code: edit.code,
        elements: singles
      })
      const resources = [...new Map([...effectiveModels.map(({ model }) => model.uri), ...edit.resources ?? []]
        .map((uri) => [uri.toString(), uri])).values()]
      Object.defineProperty(element, 'resources', { value: resources })
      element.close()
      if (edit.lifecycle) {
        const lifecycle = edit.lifecycle
        const undoText = element.undo.bind(element)
        const redoText = element.redo.bind(element)
        Object.defineProperties(element, {
          undo: {
            configurable: false,
            enumerable: false,
            value: () => {
              undoText()
              lifecycle.undo()
            },
            writable: false
          },
          redo: {
            configurable: false,
            enumerable: false,
            value: () => {
              redoText()
              lifecycle.redo()
            },
            writable: false
          }
        })
      }
      Object.defineProperty(element, 'split', {
        configurable: false,
        enumerable: false,
        value: undefined,
        writable: false
      })

      const state: AtomicElementState = {
        element,
        models: effectiveModels.map(({ model }) => model),
        resources,
        beforeAlternativeVersions,
        afterAlternativeVersions,
        lifecycle: edit.lifecycle ?? null
      }
      this.#atomicElements.set(element, state)
      this.#undoRedoService.pushElement(element)
      for (const uri of edit.resources ?? []) this.#resourceHistory.set(uri.toString(), uri)
      return { status: 'applied', element }
    } catch (error) {
      for (const single of singles.reverse()) {
        single.undo()
      }
      for (const boundary of boundaries) {
        if (boundary.reopenOnRollback) {
          boundary.element.open()
        }
      }
      throw error
    } finally {
      this.#busy = false
    }
  }

  async undo(model: monaco.editor.ITextModel): Promise<MonacoUndoRedoResult> {
    return this.#runUndoRedo('undo', model.uri)
  }

  async redo(model: monaco.editor.ITextModel): Promise<MonacoUndoRedoResult> {
    return this.#runUndoRedo('redo', model.uri)
  }

  hasResourceHistory(uri: monaco.Uri): boolean { return this.#resourceHistory.has(uri.toString()) }
  undoResource(uri: monaco.Uri): Promise<MonacoUndoRedoResult> { return this.#runUndoRedo('undo', uri) }
  redoResource(uri: monaco.Uri): Promise<MonacoUndoRedoResult> { return this.#runUndoRedo('redo', uri) }
  disposeResourceHistory(): void {
    for (const uri of [...this.#resourceHistory.values()]) this.invalidateResource(uri)
  }

  closeBoundary(model: monaco.editor.ITextModel): void {
    model.pushStackElement()
  }

  currentHistoryElement(model: monaco.editor.ITextModel): object | null {
    const element = this.#undoRedoService.getLastElement(model.uri)
    return typeof element === 'object' && element !== null ? element : null
  }

  discardCurrentHistoryElement(
    model: monaco.editor.ITextModel,
    element: object
  ): boolean {
    if (this.#busy || this.#undoRedoService.getLastElement(model.uri) !== element) {
      return false
    }
    this.#busy = true
    try {
      const result = this.#undoRedoService.undo(model.uri)
      if (result && typeof result.then === 'function') {
        throw new Error('Pinned Monaco made a single-model history discard asynchronous')
      }
      return true
    } finally {
      this.#busy = false
    }
  }

  invalidate(model: monaco.editor.ITextModel): void {
    this.invalidateResource(model.uri)
  }

  invalidateResource(uri: monaco.Uri): void {
    const invalidated = new Map<string, monaco.Uri>([
      [uri.toString(), uri]
    ])
    const pending = [uri]
    while (pending.length > 0) {
      const current = pending.pop()
      if (!current) {
        continue
      }
      const elements = this.#undoRedoService.getElements(current)
      for (const element of [...elements.past, ...elements.future]) {
        const atomic = this.#atomicElements.get(element as object)
        if (!atomic) {
          continue
        }
        for (const coupledResource of atomic.resources) {
          const resource = coupledResource.toString()
          if (!invalidated.has(resource)) {
            invalidated.set(resource, coupledResource)
            pending.push(coupledResource)
          }
        }
      }
    }

    for (const resource of invalidated.values()) {
      this.#undoRedoService.removeElements(resource)
      this.#resourceHistory.delete(resource.toString())
    }
  }

  async #runUndoRedo(
    direction: 'undo' | 'redo',
    uri: monaco.Uri
  ): Promise<MonacoUndoRedoResult> {
    if (this.#busy) {
      return { status: 'conflict', reason: 'Monaco undo adapter is busy' }
    }

    const elements = this.#undoRedoService.getElements(uri)
    const element = (direction === 'undo' ? elements.past : elements.future).at(-1)
    if (!element) {
      return { status: 'noop' }
    }

    const atomic = this.#atomicElements.get(element as object)
    if (atomic) {
      const conflict = this.#preflightAtomic(direction, atomic)
      if (conflict) {
        return { status: 'conflict', reason: conflict }
      }
    }

    this.#busy = true
    try {
      await this.#undoRedoService[direction](uri)
      return { status: 'applied' }
    } finally {
      this.#busy = false
    }
  }

  #preflightAtomic(
    direction: 'undo' | 'redo',
    atomic: AtomicElementState
  ): string | null {
    const lifecycleConflict = atomic.lifecycle?.preflight(direction)
    if (lifecycleConflict) return lifecycleConflict

    for (const uri of atomic.resources) {
      const resource = uri.toString()
      const elements = this.#undoRedoService.getElements(uri)
      const top = (direction === 'undo' ? elements.past : elements.future).at(-1)
      if (top !== atomic.element) {
        return `Atomic ${direction} is not at the history boundary for ${resource}`
      }
    }
    for (const model of atomic.models) {
      const resource = model.uri.toString()
      const expectedAlternativeVersion =
        direction === 'undo'
          ? atomic.afterAlternativeVersions.get(resource)
          : atomic.beforeAlternativeVersions.get(resource)
      if (model.getAlternativeVersionId() !== expectedAlternativeVersion) {
        return `Atomic ${direction} source baseline changed for ${resource}`
      }
    }

    return null
  }
}

function validateAtomicTextEdit(edit: MonacoAtomicTextEdit): string | null {
  if (edit.models.length === 0 && !edit.resources?.length) {
    return 'Atomic workspace edit has no models or resources'
  }
  if (edit.resources?.length && !edit.lifecycle) return 'Atomic resources require a lifecycle'

  const resources = new Set<string>()
  for (const { model, edits, beforeSelections, afterSelections } of edit.models) {
    const resource = model.uri.toString()
    if (resources.has(resource)) {
      return `Atomic workspace edit repeats model ${resource}`
    }
    resources.add(resource)

    const sorted = [...edits].sort(
      (left, right) => left.start - right.start || left.end - right.end
    )
    for (const [index, current] of sorted.entries()) {
      if (
        !Number.isInteger(current.start) ||
        !Number.isInteger(current.end) ||
        current.start < 0 ||
        current.end < current.start ||
        current.end > model.getValueLength()
      ) {
        return `Invalid UTF-16 source range for ${resource}: ${current.start}..${current.end}`
      }

      const previous = sorted[index - 1]
      if (
        previous &&
        (current.start < previous.end ||
          (current.start === previous.start &&
            (current.start === current.end || previous.start === previous.end)))
      ) {
        return `Overlapping source edits for ${resource}`
      }
    }

    const beforeSelectionIssue = validateSelectionOffsets(
      beforeSelections,
      model.getValueLength()
    )
    if (beforeSelectionIssue) {
      return `Invalid before selection for ${resource}: ${beforeSelectionIssue}`
    }
    const resultingLength = edits.reduce(
      (length, sourceEdit) =>
        length + sourceEdit.insert.length - (sourceEdit.end - sourceEdit.start),
      model.getValueLength()
    )
    const afterSelectionIssue = validateSelectionOffsets(afterSelections, resultingLength)
    if (afterSelectionIssue) {
      return `Invalid after selection for ${resource}: ${afterSelectionIssue}`
    }
  }

  return null
}

function validateSelectionOffsets(
  selections: readonly WorkspaceTextSelection[] | null | undefined,
  sourceLength: number
): string | null {
  for (const selection of selections ?? []) {
    for (const offset of [selection.anchor, selection.head]) {
      if (!Number.isInteger(offset) || offset < 0 || offset > sourceLength) {
        return String(offset)
      }
    }
  }
  return null
}

function createMonacoSelections(
  model: monaco.editor.ITextModel,
  selections: readonly WorkspaceTextSelection[] | null | undefined
): monaco.Selection[] | null {
  if (!selections) return null
  return selections.map((selection) => {
    const anchor = model.getPositionAt(selection.anchor)
    const head = model.getPositionAt(selection.head)
    return new monaco.Selection(
      anchor.lineNumber,
      anchor.column,
      head.lineNumber,
      head.column
    )
  })
}

function createMonacoEditOperations(
  model: monaco.editor.ITextModel,
  edits: readonly WorkspaceTextEdit[]
): monaco.editor.IIdentifiedSingleEditOperation[] {
  return edits.map((edit) => {
    const start = model.getPositionAt(edit.start)
    const end = model.getPositionAt(edit.end)
    return {
      range: new monaco.Range(
        start.lineNumber,
        start.column,
        end.lineNumber,
        end.column
      ),
      text: edit.insert,
      forceMoveMarkers: true
    }
  })
}

function readTextChangePosition(textChange: unknown): number {
  if (
    typeof textChange === 'object' &&
    textChange !== null &&
    'oldPosition' in textChange &&
    typeof textChange.oldPosition === 'number'
  ) {
    return textChange.oldPosition
  }
  throw new Error('Monaco TextChange no longer exposes oldPosition')
}

function isPrivateEditStackElement(value: unknown): value is MonacoPrivateEditStackElement {
  return (
    typeof value === 'object' &&
    value !== null &&
    'close' in value &&
    typeof value.close === 'function' &&
    'open' in value &&
    typeof value.open === 'function' &&
    'canAppend' in value &&
    typeof value.canAppend === 'function'
  )
}
