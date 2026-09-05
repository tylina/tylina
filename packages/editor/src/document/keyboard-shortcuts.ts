import type { DocumentArrowDirection, DocumentMoveGranularity } from '../editor/state'

export type DocumentArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
export type KeyboardShortcutPlatform = 'mac' | 'other'
export type DocumentInlineStyle = 'strong' | 'emph' | 'raw'

export interface DocumentNavigationShortcut {
  direction: DocumentArrowDirection
  granularity: DocumentMoveGranularity
  extendSelection: boolean
}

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

export function isUndoShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): boolean {
  return (
    isPrimaryModifier(event, platform) &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'z'
  )
}

export function isRedoShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): boolean {
  const key = event.key.toLowerCase()
  return (
    (isPrimaryModifier(event, platform) && event.shiftKey && key === 'z') ||
    (
      platform === 'other' &&
      event.ctrlKey &&
      !event.altKey &&
      !event.metaKey &&
      !event.shiftKey &&
      key === 'y'
    )
  )
}

export function isSelectAllShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): boolean {
  return (
    isPrimaryModifier(event, platform) &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'a'
  )
}

export function isExpandSelectionShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): boolean {
  return isSelectionLadderShortcut(event, platform, 'expand')
}

export function isShrinkSelectionShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): boolean {
  return isSelectionLadderShortcut(event, platform, 'shrink')
}

export function selectionLadderShortcutLabel(
  action: 'expand' | 'shrink',
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): string {
  if (platform === 'mac') {
    return action === 'expand' ? '⌃⌘↑' : '⌃⌘↓'
  }
  return `Ctrl+Alt+Shift+${action === 'expand' ? '→' : '←'}`
}

export function createDocumentNavigationShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): DocumentNavigationShortcut | null {
  const extendSelection = event.shiftKey
  if (event.key === 'Home' || event.key === 'End') {
    if (event.altKey) return null
    const documentBoundary = platform === 'mac' ? event.metaKey : event.ctrlKey
    const hasWrongModifier = platform === 'mac' ? event.ctrlKey : event.metaKey
    if (hasWrongModifier) return null
    return {
      direction: documentBoundary
        ? event.key === 'Home' ? 'up' : 'down'
        : event.key === 'Home' ? 'left' : 'right',
      granularity: documentBoundary ? 'document' : 'visualLine',
      extendSelection
    }
  }
  if (!isDocumentArrowKey(event.key)) return null

  if (!event.altKey && !event.ctrlKey && !event.metaKey) {
    return {
      direction: createDocumentArrowDirection(event.key),
      granularity: 'character',
      extendSelection
    }
  }
  if (
    platform === 'mac' &&
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
  ) {
    return {
      direction: createDocumentArrowDirection(event.key),
      granularity: 'word',
      extendSelection
    }
  }
  if (
    platform === 'mac' &&
    event.metaKey &&
    !event.altKey &&
    !event.ctrlKey
  ) {
    return {
      direction: createDocumentArrowDirection(event.key),
      granularity:
        event.key === 'ArrowLeft' || event.key === 'ArrowRight'
          ? 'visualLine'
          : 'document',
      extendSelection
    }
  }
  if (
    platform === 'other' &&
    event.ctrlKey &&
    !event.altKey &&
    !event.metaKey &&
    (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
  ) {
    return {
      direction: createDocumentArrowDirection(event.key),
      granularity: 'word',
      extendSelection
    }
  }
  return null
}

export function isDocumentWordDeletionShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): boolean {
  if (
    event.shiftKey ||
    (event.key !== 'Backspace' && event.key !== 'Delete')
  ) {
    return false
  }
  return platform === 'mac'
    ? event.altKey && !event.ctrlKey && !event.metaKey
    : event.ctrlKey && !event.altKey && !event.metaKey
}

export function createDocumentInlineStyleShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): DocumentInlineStyle | null {
  if (!isPrimaryModifier(event, platform) || event.shiftKey) {
    return null
  }

  const key = event.key.toLowerCase()
  return key === 'b' ? 'strong' : key === 'i' ? 'emph' : null
}

export function isDocumentInsertLineBelowShortcut(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): boolean {
  return isPrimaryModifier(event, platform) && isDocumentEnterKeyEvent(event)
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

export function isPrimaryModifier(
  event: KeyboardShortcutEvent,
  platform: KeyboardShortcutPlatform = createKeyboardShortcutPlatform()
): boolean {
  return platform === 'mac'
    ? event.metaKey && !event.altKey && !event.ctrlKey
    : event.ctrlKey && !event.altKey && !event.metaKey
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
  action: 'expand' | 'shrink'
): boolean {
  const key = platform === 'mac'
    ? action === 'expand' ? 'ArrowUp' : 'ArrowDown'
    : action === 'expand' ? 'ArrowRight' : 'ArrowLeft'
  if (event.key !== key) {
    return false
  }

  return platform === 'mac'
    ? event.ctrlKey && event.metaKey && !event.altKey && !event.shiftKey
    : event.ctrlKey && event.altKey && !event.metaKey && event.shiftKey
}
