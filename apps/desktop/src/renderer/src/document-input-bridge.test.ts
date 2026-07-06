import { describe, expect, test } from 'vitest'

import { resolveDocumentInputBridgeNonComposingInput } from './document-input-bridge'

describe('document input bridge', () => {
  test('dedupes the browser input echo after an IME composition commit', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertText',
        eventData: '',
        currentValue: '你',
        compositionJustEnded: true,
        compositionCommitText: '你',
        hasSourceSelection: true
      })
    ).toEqual({ action: 'dedupe-composition-commit' })
  })

  test('dedupes a stale preedit prefix followed by the IME commit echo', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertText',
        eventData: '你',
        currentValue: 'ni你',
        compositionJustEnded: true,
        compositionCommitText: '你',
        compositionPreeditText: 'ni',
        hasSourceSelection: true
      })
    ).toEqual({ action: 'dedupe-composition-commit' })
  })

  test('keeps the first ordinary character typed immediately after an IME commit', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertText',
        eventData: '',
        currentValue: '你1',
        compositionJustEnded: true,
        compositionCommitText: '你',
        hasSourceSelection: true
      })
    ).toEqual({ action: 'insert-text', text: '1' })
  })

  test('keeps the first space typed immediately after an IME commit', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertText',
        eventData: '',
        currentValue: '你 ',
        compositionJustEnded: true,
        compositionCommitText: '你',
        hasSourceSelection: true
      })
    ).toEqual({ action: 'insert-text', text: ' ' })
  })

  test('commits composition text from the following input when compositionend has no data', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertCompositionText',
        eventData: '你',
        currentValue: '你',
        compositionJustEnded: true,
        compositionCommitText: null,
        hasSourceSelection: true
      })
    ).toEqual({ action: 'commit-composition', text: '你' })
  })
})
