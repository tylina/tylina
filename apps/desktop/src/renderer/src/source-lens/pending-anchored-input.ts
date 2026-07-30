import {
  createDocumentNavigationShortcut,
  isDocumentWordDeletionShortcut,
  isPrimaryModifier,
  isRedoShortcut,
  isSelectAllShortcut,
  isUndoShortcut,
  type KeyboardShortcutEvent,
  type KeyboardShortcutPlatform
} from '../document/keyboard-shortcuts'
import type {
  DocumentArrowDirection,
  DocumentMoveGranularity
} from '../editor/state'
import { createDocumentSelectionMoveFocusOffset } from '../editor/state/document-text-navigation'
import {
  lineEndOffset,
  lineStartOffset,
  nextDocumentWordBoundaryOffset,
  nextSourceOffset,
  previousDocumentWordBoundaryOffset,
  previousSourceOffset
} from '../editor/source-text'
import {
  createSourceLensEnterKeyIntent,
  type SourceLensDraft,
  type SourceLensTextSelection
} from './model'
import type { PendingAnchoredSourceLensTriggerKey } from './app-bridge'
import type { PendingAnchoredSourceLensTrigger } from './app-bridge'

export interface PendingSourceLensSelection {
  anchor: number
  head: number
}

interface PendingSourceLensSnapshot {
  value: string
  selection: PendingSourceLensSelection
}

export interface PendingSourceLensInput {
  initialValue: string
  initialSelection: PendingSourceLensSelection
  value: string
  selection: PendingSourceLensSelection
  undoStack: readonly PendingSourceLensSnapshot[]
  redoStack: readonly PendingSourceLensSnapshot[]
}

export type PendingSourceLensKeyboardResult =
  | { kind: 'allow-native' | 'block' | 'cancel' | 'finish' }
  | { kind: 'update'; input: PendingSourceLensInput }

export interface PendingSourceLensInputController {
  insertText(text: string): boolean
  handleKey(
    event: KeyboardShortcutEvent,
    platform: KeyboardShortcutPlatform
  ): 'prevent-default' | 'allow-native' | null
  readSelection(): string | null
  cutSelection(): boolean
}

export function createPendingSourceLensInputController({
  read,
  update,
  cancel
}: {
  read(): PendingAnchoredSourceLensTrigger | null
  update(trigger: PendingAnchoredSourceLensTrigger): void
  cancel(): void
}): PendingSourceLensInputController {
  return {
    insertText(text) {
      const pending = read()
      if (!pending || !text) return false
      update({
        ...pending,
        input: insertPendingSourceLensText(pending.input, text),
        finishRequested: false
      })
      return true
    },
    handleKey(event, platform) {
      const pending = read()
      if (!pending) return null
      const result = applyPendingSourceLensKeyboardEvent(
        pending.input,
        event,
        platform
      )
      if (result.kind === 'allow-native') return 'allow-native'
      if (result.kind === 'cancel') {
        cancel()
      } else {
        update({
          ...pending,
          ...(result.kind === 'update' ? { input: result.input } : {}),
          finishRequested: result.kind === 'finish'
        })
      }
      return 'prevent-default'
    },
    readSelection() {
      const pending = read()
      if (!pending) return null
      return readPendingSourceLensSelectedText(pending.input) || null
    },
    cutSelection() {
      const pending = read()
      if (!pending || !readPendingSourceLensSelectedText(pending.input)) {
        return false
      }
      update({
        ...pending,
        input: cutPendingSourceLensSelectedText(pending.input),
        finishRequested: false
      })
      return true
    }
  }
}

export function createPendingSourceLensInput(
  key: PendingAnchoredSourceLensTriggerKey
): PendingSourceLensInput {
  const value = key === '$' ? '$$' : key
  return {
    initialValue: value,
    initialSelection: { anchor: 1, head: 1 },
    value,
    selection: { anchor: 1, head: 1 },
    undoStack: [],
    redoStack: []
  }
}

export function insertPendingSourceLensText(
  input: PendingSourceLensInput,
  text: string
): PendingSourceLensInput {
  if (!text) return input
  const range = normalizedSelection(input)
  const offset = range.start + text.length
  return recordPendingSourceLensEdit(input, {
    value:
      input.value.slice(0, range.start) +
      text +
      input.value.slice(range.end),
    selection: { anchor: offset, head: offset }
  })
}

export function readPendingSourceLensSelectedText(
  input: PendingSourceLensInput
): string {
  const range = normalizedSelection(input)
  return input.value.slice(range.start, range.end)
}

export function cutPendingSourceLensSelectedText(
  input: PendingSourceLensInput
): PendingSourceLensInput {
  const range = normalizedSelection(input)
  if (range.start === range.end) return input
  return recordPendingSourceLensEdit(input, {
    value: input.value.slice(0, range.start) + input.value.slice(range.end),
    selection: { anchor: range.start, head: range.start }
  })
}

export function createPendingSourceLensInitialSelection(
  input: PendingSourceLensInput
): SourceLensTextSelection {
  const range = normalizedSelection(input)
  return { start: range.start, end: range.end }
}

export function applyPendingSourceLensInputToDraft(
  draft: SourceLensDraft,
  input: PendingSourceLensInput
): SourceLensDraft {
  return {
    ...draft,
    value: input.value,
    initialSelection: createPendingSourceLensInitialSelection(input),
    ...(input.value === input.initialValue
      ? {}
      : {
          initialHistoryValue: input.initialValue,
          initialHistorySelection: normalizePendingSourceLensSelection(
            input.initialSelection,
            input.initialValue.length
          )
        }),
    sourceEditPlan: undefined,
    planningFailure: undefined
  }
}

export function applyPendingSourceLensKeyboardEvent(
  input: PendingSourceLensInput,
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform
): PendingSourceLensKeyboardResult {
  if (event.key === 'Escape') return { kind: 'cancel' }
  if (isClipboardShortcut(event, platform)) return { kind: 'allow-native' }
  if (isUndoShortcut(event, platform)) {
    return { kind: 'update', input: undoPendingSourceLensInput(input) }
  }
  if (isRedoShortcut(event, platform)) {
    return { kind: 'update', input: redoPendingSourceLensInput(input) }
  }
  if (isSelectAllShortcut(event, platform)) {
    return {
      kind: 'update',
      input: {
        ...input,
        selection: { anchor: 0, head: input.value.length }
      }
    }
  }

  const enter = createSourceLensEnterKeyIntent({
    ...event,
    suggestWidgetVisible: false,
    platform
  })
  if (enter === 'commit') return { kind: 'finish' }
  if (enter === 'insert-newline') {
    return {
      kind: 'update',
      input: insertPendingSourceLensText(input, '\n')
    }
  }
  if (enter === 'insert-line-after' || enter === 'insert-line-before') {
    return {
      kind: 'update',
      input: insertPendingSourceLensLine(input, enter)
    }
  }

  if (event.key === 'Backspace' || event.key === 'Delete') {
    if (
      event.shiftKey ||
      (
        (event.altKey || event.ctrlKey || event.metaKey) &&
        !isDocumentWordDeletionShortcut(event, platform)
      )
    ) return { kind: 'block' }
    if (
      event.key === 'Backspace' &&
      input.value.length === 0
    ) return { kind: 'finish' }
    return {
      kind: 'update',
      input: deletePendingSourceLensText(
        input,
        event.key === 'Backspace' ? 'backspace' : 'delete',
        isDocumentWordDeletionShortcut(event, platform) ? 'word' : 'character'
      )
    }
  }

  const navigation = createDocumentNavigationShortcut(event, platform)
  if (navigation) {
    return {
      kind: 'update',
      input: movePendingSourceLensSelection(
        input,
        navigation.direction,
        navigation.granularity,
        navigation.extendSelection
      )
    }
  }

  if (
    event.key === 'Tab' &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey
  ) {
    return {
      kind: 'update',
      input: insertPendingSourceLensText(input, event.shiftKey ? '' : '  ')
    }
  }
  if (
    event.key.length === 1 &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey
  ) {
    return {
      kind: 'update',
      input: insertPendingSourceLensText(input, event.key)
    }
  }
  return { kind: 'block' }
}

function deletePendingSourceLensText(
  input: PendingSourceLensInput,
  direction: 'backspace' | 'delete',
  granularity: 'character' | 'word'
): PendingSourceLensInput {
  const range = normalizedSelection(input)
  let start = range.start
  let end = range.end
  if (start === end && direction === 'backspace') {
    start = granularity === 'word'
      ? previousDocumentWordBoundaryOffset(input.value, start)
      : previousSourceOffset(input.value, start)
  } else if (start === end) {
    end = granularity === 'word'
      ? nextDocumentWordBoundaryOffset(input.value, end)
      : nextSourceOffset(input.value, end)
  }
  if (start === end) return input
  return recordPendingSourceLensEdit(input, {
    value: input.value.slice(0, start) + input.value.slice(end),
    selection: { anchor: start, head: start }
  })
}

function movePendingSourceLensSelection(
  input: PendingSourceLensInput,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity,
  extend: boolean
): PendingSourceLensInput {
  const range = normalizedSelection(input)
  const backward = direction === 'left' || direction === 'up'
  const nextHead =
    !extend && range.start !== range.end
      ? backward ? range.start : range.end
      : createDocumentSelectionMoveFocusOffset(
          input.value,
          input.selection.head,
          direction,
          granularity
        )
  return {
    ...input,
    selection: {
      anchor: extend ? input.selection.anchor : nextHead,
      head: nextHead
    }
  }
}

function insertPendingSourceLensLine(
  input: PendingSourceLensInput,
  direction: 'insert-line-after' | 'insert-line-before'
): PendingSourceLensInput {
  const offset = direction === 'insert-line-after'
    ? lineEndOffset(input.value, input.selection.head)
    : lineStartOffset(input.value, input.selection.head)
  const nextValue = input.value.slice(0, offset) + '\n' + input.value.slice(offset)
  const caret = direction === 'insert-line-after' ? offset + 1 : offset
  return recordPendingSourceLensEdit(input, {
    value: nextValue,
    selection: { anchor: caret, head: caret }
  })
}

function undoPendingSourceLensInput(
  input: PendingSourceLensInput
): PendingSourceLensInput {
  const previous = input.undoStack.at(-1)
  if (!previous) return input
  return {
    ...input,
    value: previous.value,
    selection: previous.selection,
    undoStack: input.undoStack.slice(0, -1),
    redoStack: [...input.redoStack, snapshot(input)]
  }
}

function redoPendingSourceLensInput(
  input: PendingSourceLensInput
): PendingSourceLensInput {
  const next = input.redoStack.at(-1)
  if (!next) return input
  return {
    ...input,
    value: next.value,
    selection: next.selection,
    undoStack: [...input.undoStack, snapshot(input)],
    redoStack: input.redoStack.slice(0, -1)
  }
}

function recordPendingSourceLensEdit(
  input: PendingSourceLensInput,
  next: PendingSourceLensSnapshot
): PendingSourceLensInput {
  if (
    next.value === input.value &&
    next.selection.anchor === input.selection.anchor &&
    next.selection.head === input.selection.head
  ) return input
  return {
    ...input,
    value: next.value,
    selection: next.selection,
    undoStack: [...input.undoStack, snapshot(input)],
    redoStack: []
  }
}

function normalizedSelection(
  input: PendingSourceLensInput
): SourceLensTextSelection {
  return normalizePendingSourceLensSelection(input.selection, input.value.length)
}

function normalizePendingSourceLensSelection(
  selection: PendingSourceLensSelection,
  length: number
): SourceLensTextSelection {
  const anchor = clampOffset(selection.anchor, length)
  const head = clampOffset(selection.head, length)
  return {
    start: Math.min(anchor, head),
    end: Math.max(anchor, head)
  }
}

function snapshot(input: PendingSourceLensInput): PendingSourceLensSnapshot {
  return {
    value: input.value,
    selection: { ...input.selection }
  }
}

function isClipboardShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform
): boolean {
  return (
    isPrimaryModifier(event, platform) &&
    ['c', 'v', 'x'].includes(event.key.toLowerCase())
  )
}

function clampOffset(offset: number, length: number): number {
  return Math.max(0, Math.min(offset, length))
}
