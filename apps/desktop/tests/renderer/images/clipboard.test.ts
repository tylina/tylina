// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import {
  extractClipboardImage,
  readClipboardImageBase64
} from '../../../../../packages/editor/src/images/clipboard'

describe('clipboard images', () => {
  test('extracts a supported image without intercepting text-only clipboard data', () => {
    const image = new File([new Uint8Array([1, 2, 3])], 'diagram.png', { type: 'image/png' })
    const clipboard = {
      items: [{ kind: 'file', type: 'image/png', getAsFile: () => image }],
      files: []
    } as unknown as DataTransfer

    expect(extractClipboardImage(clipboard)).toEqual({ file: image, mimeType: 'image/png' })
    expect(extractClipboardImage({
      items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }],
      files: []
    } as unknown as DataTransfer)).toBeNull()
  })

  test('reads clipboard bytes as base64', async () => {
    const image = new File([new Uint8Array([1, 2, 3])], 'diagram.png', { type: 'image/png' })
    await expect(readClipboardImageBase64(image)).resolves.toBe('AQID')
  })
})
