import type { DocumentArrowDirection, DocumentMoveGranularity } from '../editor/state'

export type DocumentArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
export type KeyboardShortcutPlatform = 'mac' | 'other'
export type DocumentInlineStyle = 'strong' | 'emph' | 'raw'

export interface KeyboardShortcutEvent {
  key: string
  code?: string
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

export function isNativeProcessKeyEvent(event: KeyboardShortcutEvent): boolean {
  return event.nativeEvent?.keyCode === 229
}

export function isDocumentEnterKeyEvent(event: KeyboardShortcutEvent): boolean {
  return event.key === 'Enter' || (event.key === 'Process' && event.code === 'Enter')
}

export function isNativeProcessEnterKeyEvent(event: KeyboardShortcutEvent): boolean {
  return (
    isNativeProcessKeyEvent(event) &&
    event.nativeEvent?.isComposing !== true &&
    isDocumentEnterKeyEvent(event)
  )
}

export function isNativeCompositionKeyEvent(event: KeyboardShortcutEvent): boolean {
  return (
    event.nativeEvent?.isComposing === true ||
    (isNativeProcessKeyEvent(event) && !isNativeProcessEnterKeyEvent(event))
  )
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

export function isSelectAllShortcut(event: KeyboardShortcutEvent): boolean {
  return isPrimaryModifier(event) && !event.shiftKey && event.key.toLowerCase() === 'a'
}

export function isExpandSelectionShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): boolean {
  return isSelectionLadderShortcut(event, platform, 'ArrowRight')
}

export function isShrinkSelectionShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): boolean {
  return isSelectionLadderShortcut(event, platform, 'ArrowLeft')
}

export function isDocumentPrimaryArrowShortcut(
  event: KeyboardShortcutEvent
): event is KeyboardShortcutEvent & { key: DocumentArrowKey } {
  return isPrimaryModifier(event) && isDocumentArrowKey(event.key)
}

export function createDocumentPrimaryArrowGranularity(
  key: DocumentArrowKey
): DocumentMoveGranularity {
  return key === 'ArrowLeft' || key === 'ArrowRight' ? 'word' : 'character'
}

export function isDocumentWordBackspaceShortcut(event: KeyboardShortcutEvent): boolean {
  return isPrimaryModifier(event) && !event.shiftKey && event.key === 'Backspace'
}

export function createDocumentInlineStyleShortcut(
  event: KeyboardShortcutEvent
): DocumentInlineStyle | null {
  if (!isPrimaryModifier(event) || event.shiftKey) {
    return null
  }

  const key = event.key.toLowerCase()
  return key === 'b' ? 'strong' : key === 'i' ? 'emph' : null
}

export function isDocumentInsertLineBelowShortcut(
  event: KeyboardShortcutEvent
): boolean {
  return isPrimaryModifier(event) && isDocumentEnterKeyEvent(event)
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

export function createKeyboardShortcutPlatform(): KeyboardShortcutPlatform {
  if (typeof navigator === 'undefined') {
    return 'other'
  }

  return /Mac|iPhone|iPad|iPod/u.test(navigator.platform) ? 'mac' : 'other'
}

function isSelectionLadderShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform,
  key: 'ArrowLeft' | 'ArrowRight'
): boolean {
  if (event.key !== key || !event.shiftKey) {
    return false
  }

  return platform === 'mac'
    ? event.ctrlKey && event.metaKey && !event.altKey
    : event.ctrlKey && event.altKey && !event.metaKey
}
