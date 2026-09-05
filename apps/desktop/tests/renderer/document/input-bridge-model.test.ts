// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import {
  createDocumentInputBridgePlacement,
  createDocumentInputBridgeStackStyle,
  createDocumentInputBridgeStyle,
  extractDocumentCompositionEndText,
  extractDocumentInputBridgeText,
  resolveDocumentInputBridgeNonComposingInput,
  shouldUpdateDocumentCompositionPreview
} from '../../../../../packages/editor/src/document/input-bridge'

describe('document input bridge', () => {
  test('keeps updating the draft while the IME composition session owns input', () => {
    expect(
      shouldUpdateDocumentCompositionPreview({
        compositionActive: true,
        nativeIsComposing: false
      })
    ).toBe(true)
    expect(
      shouldUpdateDocumentCompositionPreview({
        compositionActive: false,
        nativeIsComposing: true
      })
    ).toBe(true)
    expect(
      shouldUpdateDocumentCompositionPreview({
        compositionActive: false,
        nativeIsComposing: false
      })
    ).toBe(false)
  })

  test('dedupes the browser input echo after an IME composition commit', () => {
    expect(
      resolveDocumentInputBridgeNonComposingInput({
        inputType: 'insertText',
        eventData: '',
        currentValue: '你',
        compositionActive: false,
        compositionJustEnded: true,
        compositionCommitText: '你',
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
        compositionActive: false,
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
        compositionActive: false,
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
        compositionActive: false,
        compositionJustEnded: true,
        compositionCommitText: null,
        hasSourceSelection: true
      })
    ).toEqual({ action: 'commit-composition', text: '你' })
  })

  test('ignores a plain space input while the IME composition session is still active', () => {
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
    ).toEqual({ action: 'ignore-active-composition-input' })
  })

  test('extracts bridge text from textarea value unless event data is preferred', () => {
    const textarea = document.createElement('textarea')
    textarea.value = 'typed'

    expect(
      extractDocumentInputBridgeText({
        nativeEvent: new InputEvent('input', { data: 'event' }),
        currentTarget: textarea
      })
    ).toBe('typed')
    expect(
      extractDocumentInputBridgeText(
        {
          nativeEvent: new InputEvent('input', { data: 'event' }),
          currentTarget: textarea
        },
        { preferEventData: true }
      )
    ).toBe('event')
  })

  test('extracts composition end text from native event data', () => {
    const compositionEnd = new Event('compositionend') as Event & { data: string }
    Object.defineProperty(compositionEnd, 'data', { value: '中' })

    expect(
      extractDocumentCompositionEndText({ nativeEvent: compositionEnd })
    ).toBe('中')
    expect(
      extractDocumentCompositionEndText({ nativeEvent: new Event('compositionend') })
    ).toBe('')
  })

  test('creates input bridge placement from the first rendered caret position', () => {
    const selectedRenderedPositions = [
      { pageIndex: 1, x: 50, y: 30, height: 10, kind: 'text' as const }
    ]

    expect(
      createDocumentInputBridgeStyle({
        selectedRenderedPositions,
        pageIndex: 1,
        pageSize: { width: 100, height: 100 }
      })
    ).toEqual({
      height: '10%',
      left: '50%',
      top: '20%'
    })
    expect(
      createDocumentInputBridgePlacement({
        selectedRenderedPositions,
        svgPages: [{ pageIndex: 1, pageSize: { width: 100, height: 100 } }]
      })
    ).toEqual({
      pageIndex: 1,
      style: {
        height: '10%',
        left: '50%',
        top: '20%'
      }
    })
  })

  test('projects one stable input bridge between physical pages', () => {
    const placement = {
      pageIndex: 1,
      style: { height: '10%', left: '50%', top: '20%' }
    }
    const style = createDocumentInputBridgeStackStyle({
      placement,
      svgPages: [{
        pageIndex: 1,
        pageSize: { width: 100, height: 100 },
        pageOffset: { x: 0, y: 105 }
      }],
      documentSize: { width: 100, height: 205 },
      slidesMode: false
    })

    expect(Number.parseFloat(style?.left ?? '')).toBeCloseTo(50)
    expect(Number.parseFloat(style?.top ?? '')).toBeCloseTo(60.9756)
    expect(Number.parseFloat(style?.height ?? '')).toBeCloseTo(4.878)
  })
})
