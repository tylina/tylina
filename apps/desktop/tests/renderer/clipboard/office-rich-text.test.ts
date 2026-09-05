import { describe, expect, test } from 'vitest'

import {
  automaticRichClipboardHtmlCandidates,
  resolveRichClipboardHtml
} from '../../../../../packages/editor/src/clipboard/office-rich-text'

describe('Office rich clipboard source resolution', () => {
  test('uses Presentation MathML ahead of non-semantic Office HTML', () => {
    const result = resolveRichClipboardHtml({
      plainText: 'x',
      html: '<p><m:oMath>x</m:oMath></p>',
      officeMathml: '<math><mi>x</mi></math>'
    })

    expect(result).toEqual({
      html: '<math><mi>x</mi></math>',
      origin: 'MathML'
    })
  })

  test('resolves HTML when no semantic MathML representation is available', () => {
    const result = resolveRichClipboardHtml({
      plainText: 'Bold',
      html: '<strong>Bold</strong>'
    })

    expect(result).toEqual({
      html: '<strong>Bold</strong>',
      origin: 'text/html'
    })
  })

  test('exposes HTML as the only automatic rich candidate', () => {
    const candidates = automaticRichClipboardHtmlCandidates({
      plainText: 'Important',
      html: '<div><span style="font-weight: 700">Important</span></div>'
    })
    expect(candidates).toEqual([{
      html: '<div><span style="font-weight: 700">Important</span></div>',
      origin: 'text/html'
    }])
  })
})
