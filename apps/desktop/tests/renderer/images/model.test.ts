import { describe, expect, test } from 'vitest'

import { createTypstImageInsertion } from '../../../src/renderer/src/images/model'

describe('Typst image insertion source', () => {
  test.each([
    ['markup', '#image("assets/image.png")'],
    ['math', '#image("assets/image.png")'],
    ['code', 'image("assets/image.png")'],
    ['string', 'assets/image.png']
  ] as const)('uses the Tinymist syntax mode in %s', (mode, expected) => {
    expect(createTypstImageInsertion({ mode, relativePath: 'assets/image.png' })).toBe(expected)
  })

  test.each(['comment', 'raw'] as const)('rejects the %s syntax mode', (mode) => {
    expect(createTypstImageInsertion({ mode, relativePath: 'assets/image.png' })).toBeNull()
  })

  test('normalizes source paths and escapes Typst string contents', () => {
    expect(createTypstImageInsertion({
      mode: 'markup',
      relativePath: '..\\assets\\a"b.png'
    })).toBe('#image("../assets/a\\"b.png")')
  })
})
