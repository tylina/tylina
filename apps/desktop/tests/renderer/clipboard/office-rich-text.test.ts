import { describe, expect, test } from 'vitest'

import {
  resolveRichClipboardHtml,
  richClipboardHtmlCandidates
} from '../../../src/renderer/src/clipboard/office-rich-text'

describe('Office rich clipboard source resolution', () => {
  test('uses Presentation MathML ahead of non-semantic Office HTML', () => {
    const result = resolveRichClipboardHtml({
      plainText: 'x',
      html: '<p><m:oMath>x</m:oMath></p>',
      officeMathml: '<math><mi>x</mi></math>',
      rtf: '{\\rtf1\\ansi x}'
    })

    expect(result).toEqual({
      html: '<math><mi>x</mi></math>',
      origin: 'MathML'
    })
  })

  test('parses RTF semantically only when HTML is unavailable', () => {
    const result = resolveRichClipboardHtml({
      plainText: 'Bold and italic',
      html: '',
      rtf: '{\\rtf1\\ansi \\b Bold\\b0 and \\i italic\\i0}'
    })

    expect(result?.origin).toBe('text/rtf')
    expect(result?.html).toContain('<strong>Bold</strong>')
    expect(result?.html).toContain('<em>italic</em>')
  })

  test('keeps RTF as a semantic fallback beside styling-only PowerPoint HTML', () => {
    const candidates = richClipboardHtmlCandidates({
      plainText: 'Important',
      html: '<div><span style="font-weight: 700">Important</span></div>',
      rtf: '{\\rtf1\\ansi \\b Important\\b0}'
    })

    expect(candidates.map(({ origin }) => origin)).toEqual(['text/html', 'text/rtf'])
    expect(candidates[1].html).toContain('<strong>Important</strong>')
  })
})
