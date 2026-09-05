import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

export interface DocumentHistorySelection {
  anchor: number
  head: number
}

export type DocumentHistoryGroup = 'start' | 'continue' | 'finish'

export type DocumentHistoryOperation =
  | { kind: 'typing'; text: string; group?: DocumentHistoryGroup }
  | { kind: 'delete-left'; crossesLineBoundary?: boolean }
  | { kind: 'delete-right'; crossesLineBoundary?: boolean }
  | { kind: 'temporary' }
  | { kind: 'standalone' }

type OperationClass =
  | 'other'
  | 'typing-other'
  | 'typing-first-space'
  | 'typing-consecutive-space'
  | 'delete-left'
  | 'delete-right'
  | 'transaction'
  | 'temporary'

interface ModelHistoryContinuity {
  operation: OperationClass
  selection: DocumentHistorySelection
  modelVersion: number
}

export interface DocumentHistoryBoundary {
  commit(afterSelection: DocumentHistorySelection): void
  cancel(): void
}

export class MonacoDocumentHistoryController {
  readonly #continuity = new Map<string, ModelHistoryContinuity>()

  begin(
    model: monaco.editor.ITextModel,
    operation: DocumentHistoryOperation,
    beforeSelection: DocumentHistorySelection
  ): DocumentHistoryBoundary {
    const resource = model.uri.toString()
    const previous = this.#continuity.get(resource)
    const isContinuous =
      previous?.modelVersion === model.getVersionId() &&
      isSameSelection(previous.selection, beforeSelection)
    const previousOperation = isContinuous ? previous.operation : 'other'
    const nextOperation = classifyOperation(operation, previousOperation)
    const standalone = nextOperation === 'other'
    const startsGroup = operation.kind === 'typing' && operation.group === 'start'
    const finishesGroup = operation.kind === 'typing' && operation.group === 'finish'

    if (
      startsGroup ||
      standalone ||
      !isContinuous ||
      shouldPushStackElementBetween(previousOperation, nextOperation)
    ) {
      model.pushStackElement()
    }

    let finished = false
    return {
      commit: (afterSelection) => {
        if (finished) {
          throw new Error('Document history boundary was already completed')
        }
        finished = true

        if (standalone || finishesGroup) {
          model.pushStackElement()
          this.#continuity.delete(resource)
          return
        }

        this.#continuity.set(resource, {
          operation: nextOperation,
          selection: { ...afterSelection },
          modelVersion: model.getVersionId()
        })
      },
      cancel: () => {
        if (finished) {
          throw new Error('Document history boundary was already completed')
        }
        finished = true
        this.#continuity.delete(resource)
      }
    }
  }

  reset(model?: monaco.editor.ITextModel): void {
    if (model) {
      this.#continuity.delete(model.uri.toString())
    } else {
      this.#continuity.clear()
    }
  }

  finish(model: monaco.editor.ITextModel): void {
    model.pushStackElement()
    this.#continuity.delete(model.uri.toString())
  }
}

function classifyOperation(
  operation: DocumentHistoryOperation,
  previous: OperationClass
): OperationClass {
  if (operation.kind === 'standalone') {
    return 'other'
  }
  if (operation.kind === 'temporary') {
    return 'temporary'
  }
  if (operation.kind === 'delete-left') {
    return operation.crossesLineBoundary ? 'other' : 'delete-left'
  }
  if (operation.kind === 'delete-right') {
    return operation.crossesLineBoundary ? 'other' : 'delete-right'
  }
  if (operation.group) {
    return 'transaction'
  }
  if (operation.text !== ' ') {
    return 'typing-other'
  }
  return previous === 'typing-first-space' || previous === 'typing-consecutive-space'
    ? 'typing-consecutive-space'
    : 'typing-first-space'
}

function shouldPushStackElementBetween(
  previous: OperationClass,
  next: OperationClass
): boolean {
  if (previous === 'typing-first-space') {
    return false
  }
  return normalizeOperation(previous) !== normalizeOperation(next)
}

function normalizeOperation(operation: OperationClass): string {
  return operation === 'typing-first-space' || operation === 'typing-consecutive-space'
    ? 'space'
    : operation
}

function isSameSelection(
  left: DocumentHistorySelection,
  right: DocumentHistorySelection
): boolean {
  return left.anchor === right.anchor && left.head === right.head
}
