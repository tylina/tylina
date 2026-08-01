import { describe, expect, test } from 'vitest'

import { readEditorClipboardPayload } from '../../../src/main/application/editor-clipboard'
import { createTylinaTypstClipboardHtml } from '../../../src/shared/clipboard'

describe('desktop clipboard capture', () => {
  test('recovers internal Typst source from the standard HTML fallback', () => {
    const source = 'Paragraph\n\n= Heading'
    const html = createTylinaTypstClipboardHtml(source, source)
    const clipboard = {
      readText: () => source,
      readHTML: () => html,
      has: (mimeType: string) => mimeType === 'text/plain' || mimeType === 'text/html',
      readBuffer: () => Buffer.alloc(0)
    }

    expect(readEditorClipboardPayload(clipboard)).toMatchObject({
      plainText: source,
      html,
      typstSource: source
    })
  })

  test('decodes Microsoft 365 MathML as UTF-16LE', () => {
    const mathml = '<math><mi>x</mi></math>'
    const values = new Map<string, Buffer>([
      ['MathML', Buffer.from(`\uFEFF${mathml}\0`, 'utf16le')]
    ])
    const clipboard = {
      readText: () => 'x',
      readHTML: () => '<p>x</p>',
      has: (mimeType: string) => values.has(mimeType) || mimeType === 'text/plain' || mimeType === 'text/html',
      readBuffer: (mimeType: string) => values.get(mimeType) ?? Buffer.alloc(0)
    }

    const payload = readEditorClipboardPayload(clipboard)

    expect(payload.officeMathml).toBe(mathml)
    expect(payload.representations).toEqual(expect.arrayContaining([
      { mimeType: 'MathML', text: mathml }
    ]))
  })

  test('accepts the MathML Presentation compatibility clipboard name', () => {
    const mathml = '<math><msqrt><mi>x</mi></msqrt></math>'
    const clipboard = {
      readText: () => '',
      readHTML: () => '',
      has: (mimeType: string) => mimeType === 'MathML Presentation',
      readBuffer: (mimeType: string) => mimeType === 'MathML Presentation'
        ? Buffer.from(mathml, 'utf16le')
        : Buffer.alloc(0)
    }

    expect(readEditorClipboardPayload(clipboard).officeMathml).toBe(mathml)
  })
})
