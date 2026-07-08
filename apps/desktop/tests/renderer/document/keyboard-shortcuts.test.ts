// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import {
  createDocumentArrowDirection,
  isDocumentArrowKey,
  isDocumentBoundaryMoveShortcut,
  isDocumentInsertLineBelowShortcut,
  isExpandSelectionShortcut,
  isNativeCompositionKeyEvent,
  isRedoShortcut,
  isShrinkSelectionShortcut,
  isSourceLensKeyboardEventTarget,
  isUndoShortcut,
  type KeyboardShortcutEvent
} from '../../../src/renderer/src/document/keyboard-shortcuts'

describe('document keyboard shortcuts', () => {
  test('recognizes undo and redo shortcuts without treating Alt as primary', () => {
    expect(isUndoShortcut(event({ key: 'z', metaKey: true }))).toBe(true)
    expect(isUndoShortcut(event({ key: 'z', metaKey: true, shiftKey: true }))).toBe(
      false
    )
    expect(isUndoShortcut(event({ key: 'z', metaKey: true, altKey: true }))).toBe(
      false
    )

    expect(isRedoShortcut(event({ key: 'z', metaKey: true, shiftKey: true }))).toBe(
      true
    )
    expect(isRedoShortcut(event({ key: 'y', ctrlKey: true }))).toBe(true)
  })

  test('recognizes document selection and line insertion shortcuts', () => {
    expect(
      isExpandSelectionShortcut(event({ key: 'ArrowUp', metaKey: true, shiftKey: true }))
    ).toBe(true)
    expect(
      isShrinkSelectionShortcut(
        event({ key: 'ArrowDown', metaKey: true, shiftKey: true })
      )
    ).toBe(true)
    expect(isDocumentInsertLineBelowShortcut(event({ key: 'Enter', metaKey: true }))).toBe(
      true
    )
    expect(
      isDocumentInsertLineBelowShortcut(
        event({ key: 'Enter', metaKey: true, shiftKey: true })
      )
    ).toBe(false)
  })

  test('maps document arrow keys to movement directions', () => {
    expect(isDocumentArrowKey('ArrowLeft')).toBe(true)
    expect(isDocumentArrowKey('Home')).toBe(false)
    expect(createDocumentArrowDirection('ArrowLeft')).toBe('left')
    expect(createDocumentArrowDirection('ArrowRight')).toBe('right')
    expect(createDocumentArrowDirection('ArrowUp')).toBe('up')
    expect(createDocumentArrowDirection('ArrowDown')).toBe('down')
  })

  test('recognizes document boundary moves only on primary left and right arrows', () => {
    expect(isDocumentBoundaryMoveShortcut(event({ key: 'ArrowLeft', metaKey: true }))).toBe(
      true
    )
    expect(isDocumentBoundaryMoveShortcut(event({ key: 'ArrowRight', ctrlKey: true }))).toBe(
      true
    )
    expect(isDocumentBoundaryMoveShortcut(event({ key: 'ArrowUp', metaKey: true }))).toBe(
      false
    )
  })

  test('recognizes native IME composition key events', () => {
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
