import { describe, expect, test } from 'vitest'

import { createTypstImageInsertion } from '../../../../../packages/editor/src/images/model'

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

  test('escapes Typst string contents in a portable source path', () => {
    expect(createTypstImageInsertion({
      mode: 'markup',
      relativePath: '../assets/a"b.png'
    })).toBe('#image("../assets/a\\"b.png")')
  })

  test('does not guess a native host path at the renderer source boundary', () => {
    expect(() => createTypstImageInsertion({
      mode: 'markup',
      relativePath: '..\\assets\\image.png'
    })).toThrow('portable workspace path protocol')
  })
})
