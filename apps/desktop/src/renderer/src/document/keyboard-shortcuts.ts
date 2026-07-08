import type { DocumentArrowDirection } from '../editor/state'

export type DocumentArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'

export interface KeyboardShortcutEvent {
  key: string
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  nativeEvent?: {
    isComposing?: boolean
    keyCode?: number
  }
  target?: EventTarget | null
}

export function isNativeCompositionKeyEvent(event: KeyboardShortcutEvent): boolean {
  return event.nativeEvent?.isComposing === true || event.nativeEvent?.keyCode === 229
}

export function isSourceLensKeyboardEventTarget(event: KeyboardShortcutEvent): boolean {
  return (
    event.target instanceof Element &&
    Boolean(event.target.closest('[data-testid="source-lens"]'))
  )
}

export function isUndoShortcut(event: KeyboardShortcutEvent): boolean {
  return isPrimaryModifier(event) && !event.shiftKey && event.key.toLowerCase() === 'z'
}

export function isRedoShortcut(event: KeyboardShortcutEvent): boolean {
  const key = event.key.toLowerCase()
  return (
    (isPrimaryModifier(event) && event.shiftKey && key === 'z') ||
    (event.ctrlKey && !event.metaKey && !event.shiftKey && key === 'y')
  )
}

export function isExpandSelectionShortcut(event: KeyboardShortcutEvent): boolean {
  return event.shiftKey && isPrimaryModifier(event) && event.key === 'ArrowUp'
}

export function isShrinkSelectionShortcut(event: KeyboardShortcutEvent): boolean {
  return event.shiftKey && isPrimaryModifier(event) && event.key === 'ArrowDown'
}

export function isDocumentBoundaryMoveShortcut(
  event: KeyboardShortcutEvent
): event is KeyboardShortcutEvent & { key: 'ArrowLeft' | 'ArrowRight' } {
  return (
    isPrimaryModifier(event) &&
    (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
  )
}

export function isDocumentInsertLineBelowShortcut(
  event: KeyboardShortcutEvent
): boolean {
  return (
    event.metaKey &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    event.key === 'Enter'
  )
}

export function isDocumentArrowKey(key: string): key is DocumentArrowKey {
  return key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown'
}

export function createDocumentArrowDirection(
  key: DocumentArrowKey
): DocumentArrowDirection {
  return key === 'ArrowLeft'
    ? 'left'
    : key === 'ArrowRight'
      ? 'right'
      : key === 'ArrowUp'
        ? 'up'
        : 'down'
}

export function isPrimaryModifier(event: KeyboardShortcutEvent): boolean {
  return !event.altKey && (event.metaKey || event.ctrlKey)
}
