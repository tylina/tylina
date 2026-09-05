import { describe, expect, test } from 'vitest'

import { resolveDocumentInputBridgeNonComposingInput } from '../../../../../packages/editor/src/document/input-bridge'

describe('document input bridge', () => {
  test('treats the first plain character after a composition commit as normal input when no commit echo arrives', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertText',
        eventData: '1',
        currentValue: '1',
        compositionActive: false,
        compositionJustEnded: true,
        compositionCommitText: '中',
        hasSourceSelection: true
      })
    ).toEqual({
      action: 'insert-text',
      text: '1'
    })
  })

  test('deduplicates a late input event that echoes the composition commit text', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertText',
        eventData: '中',
        currentValue: '中',
        compositionActive: false,
        compositionJustEnded: true,
        compositionCommitText: '中',
        hasSourceSelection: true
      })
    ).toEqual({
      action: 'dedupe-composition-commit'
    })
  })

  test('keeps a typed space after composition as normal input even when the render selection is stale', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertText',
        eventData: '',
        currentValue: ' ',
        compositionActive: false,
        compositionJustEnded: true,
        compositionCommitText: '中',
        hasSourceSelection: false
      })
    ).toEqual({
      action: 'insert-text',
      text: ' '
    })
  })

  test('strips a stale composition commit prefix before inserting the next plain character', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertText',
        eventData: '',
        currentValue: '中 ',
        compositionActive: false,
        compositionJustEnded: true,
        compositionCommitText: '中',
        hasSourceSelection: true
      })
    ).toEqual({
      action: 'insert-text',
      text: ' '
    })
  })

  test('does not turn the IME confirmation space into document text before compositionend', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertText',
        eventData: ' ',
        currentValue: ' ',
        compositionActive: true,
        compositionJustEnded: false,
        compositionCommitText: null,
        hasSourceSelection: true
      })
    ).toEqual({
      action: 'ignore-active-composition-input'
    })
  })

  test('does not turn an IME confirmation Enter into a document line break', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertLineBreak',
        eventData: '',
        currentValue: '\n',
        compositionActive: false,
        compositionJustEnded: true,
        compositionCommitText: '中',
        hasSourceSelection: true
      })
    ).toEqual({
      action: 'ignore'
    })
  })

  test('leaves native line-break input to the keydown command route', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertParagraph',
        eventData: '',
        currentValue: '\n',
        compositionActive: false,
        compositionJustEnded: false,
        compositionCommitText: null,
        hasSourceSelection: true
      })
    ).toEqual({
      action: 'ignore'
    })
  })
})
