import { describe, expect, test } from 'vitest'

import { readEditorClipboardPayload } from '../../../src/main/application/editor-clipboard'

describe('desktop clipboard capture', () => {
  test('decodes Microsoft 365 MathML as UTF-16LE and preserves Office RTF', () => {
    const mathml = '<math><mi>x</mi></math>'
    const values = new Map<string, Buffer>([
      ['MathML', Buffer.from(`\uFEFF${mathml}\0`, 'utf16le')],
      ['text/rtf', Buffer.from('{\\rtf1\\ansi Office}', 'utf8')]
    ])
    const clipboard = {
      readText: () => 'x',
      readHTML: () => '<p>x</p>',
      readRTF: () => '{\\rtf1\\ansi Office}',
      has: (mimeType: string) => values.has(mimeType) || mimeType === 'text/plain' || mimeType === 'text/html',
      readBuffer: (mimeType: string) => values.get(mimeType) ?? Buffer.alloc(0)
    }

    const payload = readEditorClipboardPayload(clipboard)

    expect(payload.officeMathml).toBe(mathml)
    expect(payload.rtf).toBe('{\\rtf1\\ansi Office}')
    expect(payload.representations).toEqual(expect.arrayContaining([
      { mimeType: 'MathML', text: mathml },
      { mimeType: 'text/rtf', text: '{\\rtf1\\ansi Office}' }
    ]))
  })

  test('accepts the MathML Presentation compatibility clipboard name', () => {
    const mathml = '<math><msqrt><mi>x</mi></msqrt></math>'
    const clipboard = {
      readText: () => '',
      readHTML: () => '',
      readRTF: () => '',
      has: (mimeType: string) => mimeType === 'MathML Presentation',
      readBuffer: (mimeType: string) => mimeType === 'MathML Presentation'
        ? Buffer.from(mathml, 'utf16le')
        : Buffer.alloc(0)
    }

    expect(readEditorClipboardPayload(clipboard).officeMathml).toBe(mathml)
  })
})
