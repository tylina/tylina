// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import {
  createDocumentArrowDirection,
  createDocumentNavigationShortcut,
  isDocumentArrowKey,
  isDocumentEnterKeyEvent,
  isDocumentInsertLineBelowShortcut,
  isDocumentWordDeletionShortcut,
  isExpandSelectionShortcut,
  isNativeCompositionKeyEvent,
  isNativeProcessEnterKeyEvent,
  isNativeProcessKeyEvent,
  isRedoShortcut,
  isShrinkSelectionShortcut,
  isSourceLensKeyboardEventTarget,
  selectionLadderShortcutLabel,
  isUndoShortcut,
  type KeyboardShortcutEvent
} from '../../../../../packages/editor/src/document/keyboard-shortcuts'

describe('document keyboard shortcuts', () => {
  test('recognizes undo and redo shortcuts without treating Alt as primary', () => {
    expect(isUndoShortcut(event({ key: 'z', metaKey: true }), 'mac')).toBe(true)
    expect(isUndoShortcut(event({ key: 'z', ctrlKey: true }), 'mac')).toBe(false)
    expect(isUndoShortcut(event({ key: 'z', metaKey: true, shiftKey: true }), 'mac')).toBe(
      false
    )
    expect(isUndoShortcut(event({ key: 'z', metaKey: true, altKey: true }), 'mac')).toBe(
      false
    )

    expect(isRedoShortcut(event({ key: 'z', metaKey: true, shiftKey: true }), 'mac')).toBe(
      true
    )
    expect(isRedoShortcut(event({ key: 'y', ctrlKey: true }), 'other')).toBe(true)
  })

  test('recognizes document selection and line insertion shortcuts', () => {
    expect(
      isExpandSelectionShortcut(
        event({ key: 'ArrowUp', ctrlKey: true, metaKey: true }),
        'mac'
      )
    ).toBe(true)
    expect(
      isShrinkSelectionShortcut(
        event({ key: 'ArrowDown', ctrlKey: true, metaKey: true }),
        'mac'
      )
    ).toBe(true)
    expect(
      isExpandSelectionShortcut(
        event({ key: 'ArrowRight', ctrlKey: true, altKey: true, shiftKey: true }),
        'other'
      )
    ).toBe(true)
    expect(
      isShrinkSelectionShortcut(
        event({ key: 'ArrowLeft', ctrlKey: true, altKey: true, shiftKey: true }),
        'other'
      )
    ).toBe(true)
    expect(
      isExpandSelectionShortcut(
        event({ key: 'ArrowRight', ctrlKey: true, metaKey: true, shiftKey: true }),
        'mac'
      )
    ).toBe(false)
    expect(
      isShrinkSelectionShortcut(
        event({ key: 'ArrowLeft', ctrlKey: true, metaKey: true, shiftKey: true }),
        'mac'
      )
    ).toBe(false)
    expect(isDocumentInsertLineBelowShortcut(
      event({ key: 'Enter', metaKey: true }),
      'mac'
    )).toBe(true)
    expect(
      isDocumentInsertLineBelowShortcut(
        event({ key: 'Enter', metaKey: true, shiftKey: true }),
        'mac'
      )
    ).toBe(true)
  })

  test('formats discoverable selection ladder shortcut labels', () => {
    expect(selectionLadderShortcutLabel('expand', 'mac')).toBe('⌃⌘↑')
    expect(selectionLadderShortcutLabel('shrink', 'mac')).toBe('⌃⌘↓')
    expect(selectionLadderShortcutLabel('expand', 'other')).toBe(
      'Ctrl+Alt+Shift+→'
    )
    expect(selectionLadderShortcutLabel('shrink', 'other')).toBe(
      'Ctrl+Alt+Shift+←'
    )
  })

  test('maps document arrow keys to movement directions', () => {
    expect(isDocumentArrowKey('ArrowLeft')).toBe(true)
    expect(isDocumentArrowKey('Home')).toBe(false)
    expect(createDocumentArrowDirection('ArrowLeft')).toBe('left')
    expect(createDocumentArrowDirection('ArrowRight')).toBe('right')
    expect(createDocumentArrowDirection('ArrowUp')).toBe('up')
    expect(createDocumentArrowDirection('ArrowDown')).toBe('down')
  })

  test('maps platform navigation keys to explicit movement granularities', () => {
    expect(createDocumentNavigationShortcut(
      event({ key: 'ArrowLeft', altKey: true }),
      'mac'
    )).toEqual({
      direction: 'left',
      granularity: 'word',
      extendSelection: false
    })
    expect(createDocumentNavigationShortcut(
      event({ key: 'ArrowRight', metaKey: true, shiftKey: true }),
      'mac'
    )).toEqual({
      direction: 'right',
      granularity: 'visualLine',
      extendSelection: true
    })
    expect(createDocumentNavigationShortcut(
      event({ key: 'ArrowUp', metaKey: true }),
      'mac'
    )).toEqual({
      direction: 'up',
      granularity: 'document',
      extendSelection: false
    })
    expect(createDocumentNavigationShortcut(
      event({ key: 'ArrowRight', ctrlKey: true }),
      'other'
    )).toEqual({
      direction: 'right',
      granularity: 'word',
      extendSelection: false
    })
    expect(createDocumentNavigationShortcut(event({ key: 'Home' }), 'other')).toEqual({
      direction: 'left',
      granularity: 'visualLine',
      extendSelection: false
    })
    expect(createDocumentNavigationShortcut(
      event({ key: 'End', ctrlKey: true, shiftKey: true }),
      'other'
    )).toEqual({
      direction: 'down',
      granularity: 'document',
      extendSelection: true
    })
    expect(createDocumentNavigationShortcut(
      event({ key: 'ArrowLeft', metaKey: true }),
      'other'
    )).toBeNull()
  })

  test('recognizes platform word deletion shortcuts', () => {
    expect(isDocumentWordDeletionShortcut(
      event({ key: 'Backspace', altKey: true }),
      'mac'
    )).toBe(true)
    expect(isDocumentWordDeletionShortcut(
      event({ key: 'Backspace', metaKey: true }),
      'mac'
    )).toBe(false)
    expect(isDocumentWordDeletionShortcut(
      event({ key: 'Delete', ctrlKey: true }),
      'other'
    )).toBe(true)
    expect(
      isDocumentWordDeletionShortcut(
        event({ key: 'Backspace', ctrlKey: true, shiftKey: true }),
        'other'
      )
    ).toBe(false)
  })

  test('recognizes native IME composition key events', () => {
    expect(
      isNativeProcessKeyEvent(event({ key: 'Process', nativeEvent: { keyCode: 229 } }))
    ).toBe(true)
    expect(
      isNativeCompositionKeyEvent(event({ key: 'Process', nativeEvent: { keyCode: 229 } }))
    ).toBe(true)
    expect(
      isNativeCompositionKeyEvent(
        event({ key: 'a', nativeEvent: { isComposing: true } })
      )
    ).toBe(true)
    expect(isNativeCompositionKeyEvent(event({ key: 'a' }))).toBe(false)
  })

  test('distinguishes a false-composing Windows Process Enter from IME input', () => {
    const processEnter = event({
      key: 'Process',
      code: 'Enter',
      nativeEvent: { isComposing: false, keyCode: 229 }
    })

    expect(isDocumentEnterKeyEvent(processEnter)).toBe(true)
    expect(isNativeProcessEnterKeyEvent(processEnter)).toBe(true)
    expect(isNativeCompositionKeyEvent(processEnter)).toBe(false)
    expect(isNativeCompositionKeyEvent(event({
      ...processEnter,
      nativeEvent: { isComposing: true, keyCode: 229 }
    }))).toBe(true)
  })

  test('recognizes source lens keyboard targets through closest lens container', () => {
    document.body.innerHTML =
      '<div data-testid="source-lens"><textarea data-testid="lens-input"></textarea></div>'
    const input = document.querySelector('[data-testid="lens-input"]')

    expect(isSourceLensKeyboardEventTarget(event({ key: 'Enter', target: input }))).toBe(
      true
    )
    expect(isSourceLensKeyboardEventTarget(event({ key: 'Enter' }))).toBe(false)
  })
})

function event(
  override: Partial<KeyboardShortcutEvent> = {}
): KeyboardShortcutEvent {
  return {
    key: '',
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    target: null,
    ...override
  }
}
