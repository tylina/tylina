// @vitest-environment happy-dom

import type { KeyboardEvent } from 'react'
import { describe, expect, test, vi } from 'vitest'

import {
  routeDocumentKeyboardEvent,
  type DocumentKeyboardControls
} from '../../../src/renderer/src/document/keyboard-controller'

describe('document keyboard controller', () => {
  test('does not swallow a trigger character when no Lens session accepts it', () => {
    const controls = createControls()
    controls.sourceLens.openPendingTrigger = vi.fn(() => false)
    const event = keyboardEvent('#')

    routeDocumentKeyboardEvent(event, controls)

    expect(controls.sourceLens.openPendingTrigger).toHaveBeenCalledWith('#')
    expect(controls.sourceCommands.insertText).toHaveBeenCalledWith('#')
    expect(event.preventDefault).toHaveBeenCalledOnce()
  })

  test('keeps an accepted trigger local to its new Lens session', () => {
    const controls = createControls()
    controls.sourceLens.openPendingTrigger = vi.fn(() => true)
    const event = keyboardEvent('$')

    routeDocumentKeyboardEvent(event, controls)

    expect(controls.sourceCommands.insertText).not.toHaveBeenCalled()
    expect(event.preventDefault).toHaveBeenCalledOnce()
  })

  test('routes Shift and Primary+Shift arrows through provider selection resolution', () => {
    const controls = createControls()

    routeDocumentKeyboardEvent(keyboardEvent('ArrowRight', { shiftKey: true }), controls)
    routeDocumentKeyboardEvent(keyboardEvent('ArrowRight', {
      metaKey: true,
      shiftKey: true
    }), controls)
    routeDocumentKeyboardEvent(keyboardEvent('ArrowUp', {
      metaKey: true,
      shiftKey: true
    }), controls)

    expect(controls.targetResolution.resolveDocumentSelectionMove).toHaveBeenNthCalledWith(
      1,
      'right'
    )
    expect(controls.targetResolution.resolveDocumentSelectionMove).toHaveBeenNthCalledWith(
      2,
      'right',
      'word'
    )
    expect(controls.targetResolution.resolveDocumentSelectionMove).toHaveBeenNthCalledWith(
      3,
      'up',
      'character'
    )
  })

  test('routes undo to canonical history and keeps Lens-local events out of Document', () => {
    const controls = createControls()
    routeDocumentKeyboardEvent(keyboardEvent('z', { metaKey: true }), controls)
    expect(controls.history).toHaveBeenCalledWith('undo')

    const lens = document.createElement('div')
    lens.dataset.testid = 'source-lens'
    const input = document.createElement('textarea')
    lens.append(input)
    routeDocumentKeyboardEvent(keyboardEvent('z', { metaKey: true, target: input }), controls)
    expect(controls.history).toHaveBeenCalledOnce()
  })

  test('routes Cmd/Ctrl+A to the source-backed Document selection', () => {
    const controls = createControls()
    const macEvent = keyboardEvent('a', { metaKey: true })
    const otherEvent = keyboardEvent('A', { ctrlKey: true })

    routeDocumentKeyboardEvent(macEvent, controls)
    routeDocumentKeyboardEvent(otherEvent, controls)

    expect(macEvent.preventDefault).toHaveBeenCalledOnce()
    expect(otherEvent.preventDefault).toHaveBeenCalledOnce()
    expect(controls.selectAll).toHaveBeenCalledTimes(2)
  })

  test('routes collapsed delimiters through progressive input and keeps style shortcuts', () => {
    const controls = createControls()

    routeDocumentKeyboardEvent(keyboardEvent('*'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('_'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('`'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('b', { metaKey: true }), controls)
    routeDocumentKeyboardEvent(keyboardEvent('I', { metaKey: true }), controls)

    expect(controls.sourceCommands.insertText).toHaveBeenNthCalledWith(1, '*')
    expect(controls.sourceCommands.insertText).toHaveBeenNthCalledWith(2, '_')
    expect(controls.sourceCommands.insertText).toHaveBeenNthCalledWith(3, '`')
    expect(controls.targetResolution.toggleDocumentInlineStyle).toHaveBeenNthCalledWith(
      1,
      'strong'
    )
    expect(controls.targetResolution.toggleDocumentInlineStyle).toHaveBeenNthCalledWith(
      2,
      'emph'
    )
  })

  test('toggles paired styles only for an expanded selection', () => {
    const selected = createControls()
    selected.hasExpandedSourceSelection = true
    routeDocumentKeyboardEvent(keyboardEvent('*'), selected)
    routeDocumentKeyboardEvent(keyboardEvent('_'), selected)
    routeDocumentKeyboardEvent(keyboardEvent('`'), selected)

    expect(selected.targetResolution.toggleDocumentInlineStyle).toHaveBeenNthCalledWith(
      1,
      'strong'
    )
    expect(selected.targetResolution.toggleDocumentInlineStyle).toHaveBeenNthCalledWith(
      2,
      'emph'
    )
    expect(selected.targetResolution.toggleDocumentInlineStyle).toHaveBeenNthCalledWith(
      3,
      'raw'
    )
    expect(selected.sourceCommands.insertText).not.toHaveBeenCalled()

    const caret = createControls()
    routeDocumentKeyboardEvent(keyboardEvent('_'), caret)
    expect(caret.sourceCommands.insertText).toHaveBeenCalledWith('_')
  })

  test('keeps Lens triggers and Enter inside an active progressive input session', () => {
    const controls = createControls()
    controls.sourceCommands.isProgressiveInputActive = vi.fn(() => true)

    routeDocumentKeyboardEvent(keyboardEvent('#'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('<'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)

    expect(controls.sourceLens.openPendingTrigger).not.toHaveBeenCalled()
    expect(controls.sourceLens.openLabelTrigger).not.toHaveBeenCalled()
    expect(controls.sourceLens.openDocumentTarget).not.toHaveBeenCalled()
    expect(controls.sourceCommands.insertText).toHaveBeenNthCalledWith(1, '#')
    expect(controls.sourceCommands.insertText).toHaveBeenNthCalledWith(2, '<')
    expect(controls.sourceCommands.insertText).toHaveBeenNthCalledWith(3, '\n')
  })

  test('lets progressive input consume Backspace before semantic deletion', () => {
    const controls = createControls()
    controls.sourceCommands.deleteProgressiveInputBackward = vi.fn(() => true)

    routeDocumentKeyboardEvent(keyboardEvent('Backspace'), controls)

    expect(controls.sourceCommands.deleteProgressiveInputBackward).toHaveBeenCalledOnce()
    expect(controls.targetResolution.resolveDocumentDeletion).not.toHaveBeenCalled()
  })

  test('uses the preferred break below for Cmd+Enter and a line break for Shift+Cmd+Enter', () => {
    const controls = createControls()

    routeDocumentKeyboardEvent(keyboardEvent('Tab'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Tab', { shiftKey: true }), controls)
    routeDocumentKeyboardEvent(keyboardEvent(']', { metaKey: true }), controls)
    routeDocumentKeyboardEvent(keyboardEvent('[', { ctrlKey: true }), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Enter', { metaKey: true }), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Enter', {
      metaKey: true,
      shiftKey: true
    }), controls)

    expect(controls.sourceCommands.execute).toHaveBeenNthCalledWith(1, 'indentList')
    expect(controls.sourceCommands.execute).toHaveBeenNthCalledWith(2, 'outdentList')
    expect(controls.sourceCommands.execute).toHaveBeenNthCalledWith(3, 'indentLines')
    expect(controls.sourceCommands.execute).toHaveBeenNthCalledWith(4, 'outdentLines')
    expect(controls.sourceCommands.insertLineBelow).toHaveBeenNthCalledWith(
      1,
      '\n\n'
    )
    expect(controls.sourceCommands.insertLineBelow).toHaveBeenNthCalledWith(
      2,
      '\n'
    )
    expect(controls.sourceCommands.execute).toHaveBeenCalledTimes(4)
  })

  test('applies the one-newline preference to Cmd+Enter without changing Shift+Cmd+Enter', () => {
    const controls = createControls()
    controls.documentEnterBehavior = 'line-break'

    routeDocumentKeyboardEvent(keyboardEvent('Enter', { metaKey: true }), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Enter', {
      metaKey: true,
      shiftKey: true
    }), controls)

    expect(controls.sourceCommands.insertLineBelow).toHaveBeenNthCalledWith(1, '\n')
    expect(controls.sourceCommands.insertLineBelow).toHaveBeenNthCalledWith(2, '\n')
  })

  test('starts a new paragraph with Enter and keeps Shift+Enter to one newline', () => {
    const controls = createControls()

    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)
    routeDocumentKeyboardEvent(
      keyboardEvent('Enter', { shiftKey: true }),
      controls
    )

    expect(controls.sourceCommands.insertText).toHaveBeenCalledOnce()
    expect(controls.sourceCommands.insertText).toHaveBeenCalledWith('\n\n')
    expect(controls.sourceCommands.insertSoftLineBreak).toHaveBeenCalledOnce()
  })

  test('routes a false-composing Windows Process Enter through the same semantics', () => {
    const caretControls = createControls()
    const caretEvent = keyboardEvent('Process', {
      code: 'Enter',
      nativeEvent: {
        isComposing: false,
        keyCode: 229
      } as KeyboardEvent<HTMLElement>['nativeEvent']
    })

    routeDocumentKeyboardEvent(caretEvent, caretControls)

    expect(caretEvent.preventDefault).toHaveBeenCalledOnce()
    expect(caretControls.sourceCommands.insertText).toHaveBeenCalledWith('\n\n')

    const structureControls = createControls()
    structureControls.hasExpandedSourceSelection = true
    routeDocumentKeyboardEvent(keyboardEvent('Process', {
      code: 'Enter',
      nativeEvent: {
        isComposing: false,
        keyCode: 229
      } as KeyboardEvent<HTMLElement>['nativeEvent']
    }), structureControls)

    expect(structureControls.sourceLens.openDocumentTarget).toHaveBeenCalledOnce()
    expect(structureControls.sourceLens.openSelection).toHaveBeenCalledOnce()
    expect(structureControls.sourceCommands.insertText).not.toHaveBeenCalled()
  })

  test('can restore one-newline Enter without changing Shift+Enter', () => {
    const controls = createControls()
    controls.documentEnterBehavior = 'line-break'

    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)
    routeDocumentKeyboardEvent(
      keyboardEvent('Enter', { shiftKey: true }),
      controls
    )

    expect(controls.sourceCommands.insertText).toHaveBeenCalledWith('\n')
    expect(controls.sourceCommands.insertSoftLineBreak).toHaveBeenCalledOnce()
  })

  test('keeps structure Enter routed to Lens instead of the newline preference', () => {
    const controls = createControls()
    controls.hasExpandedSourceSelection = true

    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)

    expect(controls.sourceLens.openDocumentTarget).toHaveBeenCalledOnce()
    expect(controls.sourceLens.openSelection).toHaveBeenCalledOnce()
    expect(controls.sourceCommands.insertText).not.toHaveBeenCalled()
  })

  test('waits for rendered geometry instead of replacing an expanded selection', () => {
    const controls = createControls()
    controls.hasExpandedSourceSelection = true

    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)

    expect(controls.sourceLens.openSelection).toHaveBeenCalledOnce()
    expect(controls.sourceCommands.insertText).not.toHaveBeenCalled()
  })

  test('evaluates Enter after pending target commands settle', () => {
    const controls = createControls()
    const queuedActions: Array<() => void> = []
    controls.targetResolution.runAfterPendingDocumentCommands = vi.fn((action) => {
      queuedActions.push(action)
    })

    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)
    controls.hasExpandedSourceSelection = true
    expect(controls.sourceCommands.insertText).not.toHaveBeenCalled()

    queuedActions[0]?.()

    expect(controls.sourceLens.openSelection).toHaveBeenCalledOnce()
    expect(controls.sourceCommands.insertText).not.toHaveBeenCalled()
  })

  test('keeps Shift+Enter text replacement separate from structure editing', () => {
    const textSelection = createControls()
    textSelection.hasExpandedSourceSelection = true
    textSelection.hasDocumentTextSelection = true

    routeDocumentKeyboardEvent(
      keyboardEvent('Enter', { shiftKey: true }),
      textSelection
    )

    expect(textSelection.sourceCommands.insertSoftLineBreak).toHaveBeenCalledOnce()
    expect(textSelection.sourceCommands.insertText).not.toHaveBeenCalled()
    expect(textSelection.sourceLens.openSelection).not.toHaveBeenCalled()

    const structureSelection = createControls()
    structureSelection.hasExpandedSourceSelection = true

    routeDocumentKeyboardEvent(
      keyboardEvent('Enter', { shiftKey: true }),
      structureSelection
    )

    expect(structureSelection.sourceCommands.insertText).not.toHaveBeenCalled()
    expect(structureSelection.sourceLens.openSelection).toHaveBeenCalledOnce()
  })

  test('does not route Document commands while a Lens owns the keyboard', () => {
    const controls = createControls()
    controls.hasSourceLens = true
    controls.hasExpandedSourceSelection = true

    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Enter', { shiftKey: true }), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Backspace'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Delete'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('ArrowRight'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('x'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('z', { metaKey: true }), controls)

    expect(controls.sourceCommands.insertText).not.toHaveBeenCalled()
    expect(controls.sourceCommands.insertSoftLineBreak).not.toHaveBeenCalled()
    expect(controls.sourceCommands.deleteProgressiveInputBackward).not.toHaveBeenCalled()
    expect(controls.targetResolution.resolveDocumentDeletion).not.toHaveBeenCalled()
    expect(controls.targetResolution.resolveDocumentTargetMove).not.toHaveBeenCalled()
    expect(controls.history).not.toHaveBeenCalled()
    expect(controls.sourceLens.openDocumentTarget).not.toHaveBeenCalled()
    expect(controls.sourceLens.openSelection).not.toHaveBeenCalled()
  })

  test('blocks Document input while selection Lens activation is pending', () => {
    const controls = createControls()
    controls.hasSourceLens = true
    controls.sourceLens.activationPending = vi.fn(() => true)
    const event = keyboardEvent('x')

    routeDocumentKeyboardEvent(event, controls)

    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(controls.sourceCommands.insertText).not.toHaveBeenCalled()
  })

  test('blocks Document input while a dependent Enter action is queued', () => {
    const controls = createControls()
    controls.targetResolution.hasPendingDocumentAction = vi.fn(() => true)
    const event = keyboardEvent('x')

    routeDocumentKeyboardEvent(event, controls)

    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(controls.sourceCommands.insertText).not.toHaveBeenCalled()
  })

  test('lets Escape cancel a dependent Enter action before it runs', () => {
    const controls = createControls()
    controls.targetResolution.hasPendingDocumentAction = vi.fn(() => true)
    const event = keyboardEvent('Escape')

    routeDocumentKeyboardEvent(event, controls)

    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(
      controls.targetResolution.cancelPendingDocumentCommands
    ).toHaveBeenCalledOnce()
  })

  test('lets Escape cancel a Lens after focus has already left its editor', () => {
    const controls = createControls()
    controls.hasSourceLens = true
    const event = keyboardEvent('Escape')

    routeDocumentKeyboardEvent(event, controls)

    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(controls.sourceLens.cancel).toHaveBeenCalledOnce()
  })
})

function createControls(): DocumentKeyboardControls {
  return {
    hasSourceSelection: true,
    hasExpandedSourceSelection: false,
    hasDocumentTextSelection: false,
    documentEnterBehavior: 'paragraph-break',
    hasSourceLens: false,
    history: vi.fn(),
    sourceCommands: {
      execute: vi.fn(),
      insertLineBelow: vi.fn(),
      insertSoftLineBreak: vi.fn(),
      insertText: vi.fn(),
      isProgressiveInputActive: vi.fn(() => false),
      deleteProgressiveInputBackward: vi.fn(() => false)
    },
    targetResolution: {
      cancelPendingDocumentCommands: vi.fn(),
      hasPendingDocumentAction: vi.fn(() => false),
      runAfterPendingDocumentCommands: vi.fn((action) => action()),
      resolveDocumentTargetMove: vi.fn(),
      resolveDocumentSelectionMove: vi.fn(),
      resolveDocumentDeletion: vi.fn(),
      resolveLabelAttachTrigger: vi.fn(),
      toggleDocumentInlineStyle: vi.fn()
    },
    sourceLens: {
      activationPending: vi.fn(() => false),
      cancel: vi.fn(),
      openPendingTrigger: vi.fn(() => false),
      openLabelTrigger: vi.fn(() => false),
      openDocumentTarget: vi.fn(() => false),
      openSelection: vi.fn()
    },
    expandSelection: vi.fn(),
    shrinkSelection: vi.fn(),
    selectAll: vi.fn()
  }
}

function keyboardEvent(
  key: string,
  overrides: Partial<KeyboardEvent<HTMLElement>> = {}
): KeyboardEvent<HTMLElement> {
  return {
    key,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    defaultPrevented: false,
    nativeEvent: { isComposing: false, keyCode: 0 },
    preventDefault: vi.fn(),
    target: null,
    ...overrides
  } as unknown as KeyboardEvent<HTMLElement>
}
