// @vitest-environment happy-dom

import type { KeyboardEvent } from 'react'
import { describe, expect, test, vi } from 'vitest'

import {
  routeDocumentKeyboardEvent,
  type DocumentKeyboardControls
} from '../../../../../packages/editor/src/document/keyboard-controller'

describe('document keyboard controller', () => {
  test('keeps Lens keys behind text that was accepted by the Document FIFO before activation', () => {
    const controls = createControls()
    controls.hasSourceLens = true
    const received: string[] = []
    const pending: Array<() => unknown> = [() => received.push('Fast')]
    controls.targetResolution.hasPendingDocumentAction = () => true
    controls.targetResolution.runAfterPendingDocumentCommands = (_document, lens) => {
      if (lens) pending.push(lens)
    }
    controls.sourceLens.handlePendingKey = (event) => {
      received.push(event.key)
      return 'prevent-default'
    }
    routeDocumentKeyboardEvent(keyboardEvent('Backspace'), controls)
    pending.push(() => received.push('er'))
    routeDocumentKeyboardEvent(keyboardEvent('ArrowLeft'), controls)
    expect(received).toEqual([])
    for (const action of pending) action()
    expect(received).toEqual(['Fast', 'Backspace', 'er', 'ArrowLeft'])
  })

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

  test.each(['$', '#', '@', '<'])(
    'inserts %s as raw text inside a provider-confirmed inline raw',
    (key) => {
      const controls = createControls()
      controls.sourceCommands.isInlineRawInputActive = vi.fn(() => true)

      routeDocumentKeyboardEvent(keyboardEvent(key), controls)

      expect(controls.sourceCommands.insertText).toHaveBeenCalledWith(key)
      expect(controls.sourceLens.openPendingTrigger).not.toHaveBeenCalled()
      expect(controls.sourceLens.openLabelTrigger).not.toHaveBeenCalled()
    }
  )

  test('routes macOS Shift arrows through platform navigation intents', () => {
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
      'right',
      'character', expect.any(Function)
    )
    expect(controls.targetResolution.resolveDocumentSelectionMove).toHaveBeenNthCalledWith(
      2,
      'right',
      'visualLine', expect.any(Function)
    )
    expect(controls.targetResolution.resolveDocumentSelectionMove).toHaveBeenNthCalledWith(
      3,
      'up',
      'document', expect.any(Function)
    )
  })

  test('routes macOS Ctrl+Cmd Up and Down through the selection ladder', () => {
    const controls = createControls()
    const expand = keyboardEvent('ArrowUp', { ctrlKey: true, metaKey: true })
    const shrink = keyboardEvent('ArrowDown', { ctrlKey: true, metaKey: true })

    routeDocumentKeyboardEvent(expand, controls)
    routeDocumentKeyboardEvent(shrink, controls)

    expect(expand.preventDefault).toHaveBeenCalledOnce()
    expect(shrink.preventDefault).toHaveBeenCalledOnce()
    expect(controls.expandSelection).toHaveBeenCalledOnce()
    expect(controls.shrinkSelection).toHaveBeenCalledOnce()
    expect(
      controls.targetResolution.resolveDocumentTargetMove
    ).not.toHaveBeenCalled()
  })

  test('routes macOS and Windows word, visual-line, and document moves distinctly', () => {
    const mac = createControls('mac')
    const other = createControls('other')

    routeDocumentKeyboardEvent(
      keyboardEvent('ArrowLeft', { altKey: true }),
      mac
    )
    routeDocumentKeyboardEvent(
      keyboardEvent('ArrowRight', { metaKey: true }),
      mac
    )
    routeDocumentKeyboardEvent(
      keyboardEvent('ArrowDown', { metaKey: true }),
      mac
    )
    routeDocumentKeyboardEvent(
      keyboardEvent('ArrowLeft', { ctrlKey: true }),
      other
    )
    routeDocumentKeyboardEvent(keyboardEvent('Home'), other)
    routeDocumentKeyboardEvent(
      keyboardEvent('End', { ctrlKey: true }),
      other
    )

    expect(mac.targetResolution.resolveDocumentTargetMove).toHaveBeenNthCalledWith(
      1, 'left', 'word', undefined, expect.any(Function)
    )
    expect(mac.targetResolution.resolveDocumentTargetMove).toHaveBeenNthCalledWith(
      2, 'right', 'visualLine', undefined, expect.any(Function)
    )
    expect(mac.targetResolution.resolveDocumentTargetMove).toHaveBeenNthCalledWith(
      3, 'down', 'document', undefined, expect.any(Function)
    )
    expect(other.targetResolution.resolveDocumentTargetMove).toHaveBeenNthCalledWith(
      1, 'left', 'word', undefined, expect.any(Function)
    )
    expect(other.targetResolution.resolveDocumentTargetMove).toHaveBeenNthCalledWith(
      2, 'left', 'visualLine', undefined, expect.any(Function)
    )
    expect(other.targetResolution.resolveDocumentTargetMove).toHaveBeenNthCalledWith(
      3, 'down', 'document', undefined, expect.any(Function)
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
    const mac = createControls('mac')
    const other = createControls('other')
    const macEvent = keyboardEvent('a', { metaKey: true })
    const otherEvent = keyboardEvent('A', { ctrlKey: true })

    routeDocumentKeyboardEvent(macEvent, mac)
    routeDocumentKeyboardEvent(otherEvent, other)

    expect(macEvent.preventDefault).toHaveBeenCalledOnce()
    expect(otherEvent.preventDefault).toHaveBeenCalledOnce()
    expect(mac.selectAll).toHaveBeenCalledOnce()
    expect(other.selectAll).toHaveBeenCalledOnce()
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
    selected.selectionKind = 'text-selection'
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

  test('keeps Lens triggers and paragraph Enter inside a progressive input session', () => {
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
    expect(controls.sourceCommands.insertBreak).toHaveBeenCalledWith('paragraph')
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
    routeDocumentKeyboardEvent(keyboardEvent('[', { metaKey: true }), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Enter', { metaKey: true }), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Enter', {
      metaKey: true,
      shiftKey: true
    }), controls)

    expect(controls.sourceCommands.execute).toHaveBeenNthCalledWith(
      1,
      'indentList',
      { kind: 'tab', indent: true }
    )
    expect(controls.sourceCommands.execute).toHaveBeenNthCalledWith(
      2,
      'outdentList',
      { kind: 'tab', indent: false }
    )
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

  test('routes platform word deletion without treating Command as word deletion on macOS', () => {
    const mac = createControls('mac')
    const other = createControls('other')

    routeDocumentKeyboardEvent(
      keyboardEvent('Backspace', { altKey: true }),
      mac
    )
    routeDocumentKeyboardEvent(
      keyboardEvent('Delete', { ctrlKey: true }),
      other
    )
    routeDocumentKeyboardEvent(
      keyboardEvent('Backspace', { metaKey: true }),
      mac
    )

    expect(mac.targetResolution.resolveDocumentDeletion).toHaveBeenCalledOnce()
    expect(mac.targetResolution.resolveDocumentDeletion).toHaveBeenCalledWith(
      'backspace',
      'word', expect.any(Function)
    )
    expect(other.targetResolution.resolveDocumentDeletion).toHaveBeenCalledWith(
      'delete',
      'word', expect.any(Function)
    )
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

  test('starts a paragraph with Enter and uses an explicit line break for Shift+Enter', () => {
    const controls = createControls()

    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)
    routeDocumentKeyboardEvent(
      keyboardEvent('Enter', { shiftKey: true }),
      controls
    )

    expect(controls.sourceCommands.insertBreak).toHaveBeenNthCalledWith(1, 'paragraph')
    expect(controls.sourceCommands.insertBreak).toHaveBeenNthCalledWith(2, 'line')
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
    expect(caretControls.sourceCommands.insertBreak).toHaveBeenCalledWith('paragraph')

    const structureControls = createControls()
    structureControls.selectionKind = 'structure-selection'
    routeDocumentKeyboardEvent(keyboardEvent('Process', {
      code: 'Enter',
      nativeEvent: {
        isComposing: false,
        keyCode: 229
      } as KeyboardEvent<HTMLElement>['nativeEvent']
    }), structureControls)

    expect(structureControls.sourceLens.openDocumentTarget).toHaveBeenCalledOnce()
    expect(structureControls.sourceLens.openSelection).toHaveBeenCalledOnce()
    expect(structureControls.sourceCommands.insertBreak).not.toHaveBeenCalled()
  })

  test('can restore one-newline Enter without changing Shift+Enter', () => {
    const controls = createControls()
    controls.documentEnterBehavior = 'line-break'

    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)
    routeDocumentKeyboardEvent(
      keyboardEvent('Enter', { shiftKey: true }),
      controls
    )

    expect(controls.sourceCommands.insertBreak).toHaveBeenCalledTimes(2)
    expect(controls.sourceCommands.insertBreak).toHaveBeenNthCalledWith(1, 'line')
    expect(controls.sourceCommands.insertBreak).toHaveBeenNthCalledWith(2, 'line')
  })

  test('keeps structure Enter routed to Lens instead of the newline preference', () => {
    const controls = createControls()
    controls.selectionKind = 'structure-selection'

    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)

    expect(controls.sourceLens.openDocumentTarget).toHaveBeenCalledOnce()
    expect(controls.sourceLens.openSelection).toHaveBeenCalledOnce()
    expect(controls.sourceCommands.insertBreak).not.toHaveBeenCalled()
  })

  test('waits for rendered geometry instead of replacing an expanded selection', () => {
    const controls = createControls()
    controls.selectionKind = 'structure-selection'

    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)

    expect(controls.sourceLens.openSelection).toHaveBeenCalledOnce()
    expect(controls.sourceCommands.insertBreak).not.toHaveBeenCalled()
  })

  test('evaluates Enter after pending target commands settle', () => {
    const controls = createControls()
    const queuedActions: Array<() => void> = []
    controls.targetResolution.runAfterPendingDocumentCommands = vi.fn((action) => {
      queuedActions.push(action)
    })

    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)
    controls.selectionKind = 'structure-selection'
    expect(controls.sourceCommands.insertBreak).not.toHaveBeenCalled()

    queuedActions[0]?.()

    expect(controls.sourceLens.openSelection).toHaveBeenCalledOnce()
    expect(controls.sourceCommands.insertBreak).not.toHaveBeenCalled()
  })

  test('evaluates Cmd+Enter after pending target commands settle', () => {
    const controls = createControls()
    const queuedActions: Array<() => void> = []
    controls.targetResolution.runAfterPendingDocumentCommands = vi.fn((action) => {
      queuedActions.push(action)
    })

    routeDocumentKeyboardEvent(
      keyboardEvent('Enter', { metaKey: true }),
      controls
    )
    expect(controls.sourceCommands.insertLineBelow).not.toHaveBeenCalled()

    controls.documentEnterBehavior = 'line-break'
    queuedActions[0]?.()

    expect(controls.sourceCommands.insertLineBelow).toHaveBeenCalledWith('\n\n')
  })

  test('keeps Shift+Enter text replacement separate from structure editing', () => {
    const textSelection = createControls()
    textSelection.selectionKind = 'text-selection'

    routeDocumentKeyboardEvent(
      keyboardEvent('Enter', { shiftKey: true }),
      textSelection
    )

    expect(textSelection.sourceCommands.insertBreak).toHaveBeenCalledWith('line')
    expect(textSelection.sourceLens.openSelection).not.toHaveBeenCalled()

    const structureSelection = createControls()
    structureSelection.selectionKind = 'structure-selection'

    routeDocumentKeyboardEvent(
      keyboardEvent('Enter', { shiftKey: true }),
      structureSelection
    )

    expect(structureSelection.sourceCommands.insertBreak).not.toHaveBeenCalled()
    expect(structureSelection.sourceLens.openDocumentTarget).not.toHaveBeenCalled()
    expect(structureSelection.sourceLens.openSelection).not.toHaveBeenCalled()
  })

  test('does not route Document commands while a Lens owns the keyboard', () => {
    const controls = createControls()
    controls.hasSourceLens = true
    controls.selectionKind = 'structure-selection'

    routeDocumentKeyboardEvent(keyboardEvent('Enter'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Enter', { shiftKey: true }), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Backspace'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('Delete'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('ArrowRight'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('x'), controls)
    routeDocumentKeyboardEvent(keyboardEvent('z', { metaKey: true }), controls)

    expect(controls.sourceCommands.insertText).not.toHaveBeenCalled()
    expect(controls.sourceCommands.insertBreak).not.toHaveBeenCalled()
    expect(controls.sourceCommands.deleteProgressiveInputBackward).not.toHaveBeenCalled()
    expect(controls.targetResolution.resolveDocumentDeletion).not.toHaveBeenCalled()
    expect(controls.targetResolution.resolveDocumentTargetMove).not.toHaveBeenCalled()
    expect(controls.history).not.toHaveBeenCalled()
    expect(controls.sourceLens.openDocumentTarget).not.toHaveBeenCalled()
    expect(controls.sourceLens.openSelection).not.toHaveBeenCalled()
  })

  test('keeps stale Document input out while a Lens is taking ownership', () => {
    const controls = createControls()
    controls.hasSourceLens = true
    const event = keyboardEvent('x')

    routeDocumentKeyboardEvent(event, controls)

    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(controls.sourceCommands.insertText).not.toHaveBeenCalled()
    expect(controls.sourceLens.insertQueuedText).toHaveBeenCalledWith('x')
  })

  test('routes pending trigger editing but preserves the native paste event', () => {
    const controls = createControls()
    controls.hasSourceLens = true
    controls.sourceLens.handlePendingKey = vi.fn()
      .mockReturnValueOnce('prevent-default')
      .mockReturnValueOnce('allow-native')
    const backspace = keyboardEvent('Backspace')
    const paste = keyboardEvent('v', { metaKey: true })

    routeDocumentKeyboardEvent(backspace, controls)
    routeDocumentKeyboardEvent(paste, controls)

    expect(backspace.preventDefault).toHaveBeenCalledOnce()
    expect(paste.preventDefault).not.toHaveBeenCalled()
    expect(controls.sourceLens.handlePendingKey).toHaveBeenNthCalledWith(
      1,
      backspace,
      'mac'
    )
    expect(controls.sourceLens.handlePendingKey).toHaveBeenNthCalledWith(
      2,
      paste,
      'mac'
    )
    expect(controls.targetResolution.resolveDocumentDeletion).not.toHaveBeenCalled()
  })

  test('replays Document input after a dependent Enter action instead of dropping it', () => {
    const controls = createControls()
    controls.targetResolution.hasPendingDocumentAction = vi.fn(() => true)
    const queuedActions: Array<() => void> = []
    controls.targetResolution.runAfterPendingDocumentCommands = vi.fn((action) => {
      queuedActions.push(action)
    })
    const event = keyboardEvent('x')

    routeDocumentKeyboardEvent(event, controls)

    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(controls.sourceCommands.insertText).not.toHaveBeenCalled()
    expect(queuedActions).toHaveLength(1)

    queuedActions[0]?.()

    expect(controls.sourceCommands.insertText).toHaveBeenCalledWith('x')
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

  test('lets Escape hide in-flow inline source markers before changing selection', () => {
    const controls = createControls()
    controls.dismissInlineMarkupSource = vi.fn(() => true)
    const event = keyboardEvent('Escape')

    routeDocumentKeyboardEvent(event, controls)

    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(controls.dismissInlineMarkupSource).toHaveBeenCalledOnce()
    expect(controls.shrinkSelection).not.toHaveBeenCalled()
  })
})

function createControls(
  platform: DocumentKeyboardControls['platform'] = 'mac'
): DocumentKeyboardControls {
  return {
    platform,
    selectionKind: 'caret',
    documentEnterBehavior: 'paragraph-break',
    hasSourceLens: false,
    history: vi.fn(),
    sourceCommands: {
      execute: vi.fn(),
      insertLineBelow: vi.fn(),
      insertBreak: vi.fn(),
      insertText: vi.fn(),
      isInlineRawInputActive: vi.fn(() => false),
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
      cancel: vi.fn(),
      handlePendingKey: vi.fn(() => null),
      openPendingTrigger: vi.fn(() => false),
      insertQueuedText: vi.fn(() => false),
      openLabelTrigger: vi.fn(() => false),
      openDocumentTarget: vi.fn(() => false),
      openSelection: vi.fn()
    },
    expandSelection: vi.fn(),
    shrinkSelection: vi.fn(),
    selectAll: vi.fn(),
    dismissInlineMarkupSource: vi.fn(() => false)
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
