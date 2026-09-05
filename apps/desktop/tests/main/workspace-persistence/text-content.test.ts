import { describe, expect, test } from 'vitest'

import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'

const encode = (text: string): Uint8Array => new TextEncoder().encode(text)

describe('editable workspace text detection', () => {
  test('round-trips a UTF-8 BOM and CRLF without creating a Git change on import', () => {
    const bytes = encode('\ufeffHello 中文\r\n')
    const text = decodeEditableUtf8Text(bytes, '/workspace/main.typ')
    expect(text).toBe('\ufeffHello 中文\r\n')
    expect(encode(text!)).toEqual(bytes)
  })
  test('accepts empty and valid UTF-8 text independently of text extension', () => {
    expect(decodeEditableUtf8Text(encode(''), '/workspace/README')).toBe('')
    expect(decodeEditableUtf8Text(
      encode('<svg><text>中文 😀</text></svg>'),
      '/workspace/figure.svg'
    )).toBe('<svg><text>中文 😀</text></svg>')
  })

  test('rejects invalid UTF-8, binary control bytes, and known binary formats', () => {
    expect(decodeEditableUtf8Text(new Uint8Array([0xc3, 0x28]), '/workspace/data')).toBeNull()
    expect(decodeEditableUtf8Text(encode('before\0after'), '/workspace/data')).toBeNull()
    expect(decodeEditableUtf8Text(encode('not actually an image'), '/workspace/image.PNG'))
      .toBeNull()
    expect(decodeEditableUtf8Text(encode('font collection bytes'), '/workspace/fonts/custom.TTC'))
      .toBeNull()
  })
})
