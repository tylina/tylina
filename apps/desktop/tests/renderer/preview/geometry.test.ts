import { describe, expect, test } from 'vitest'

import {
  createTypstPageOverlayStyle,
  createTypstPreviewDocumentSize,
  createTypstPreviewStackStyle,
  getRenderedSvgPageOffset
} from '../../../src/renderer/src/preview/geometry'

describe('preview geometry', () => {
  test('creates a document size that includes page offsets', () => {
    expect(
      createTypstPreviewDocumentSize([
        {
          pageSize: { width: 100, height: 200 },
          pageOffset: { x: 0, y: 0 }
        },
        {
          pageSize: { width: 80, height: 120 },
          pageOffset: { x: 10, y: 205 }
        }
      ])
    ).toEqual({
      width: 100,
      height: 325
    })
  })

  test('omits stack style when there is no document size', () => {
    expect(createTypstPreviewStackStyle(null)).toBeUndefined()
    expect(createTypstPreviewStackStyle({ width: 100, height: 50 })).toEqual({
      aspectRatio: '100 / 50'
    })
  })

  test('creates percentage page overlay styles from document geometry', () => {
    expect(
      createTypstPageOverlayStyle({
        page: {
          pageSize: { width: 50, height: 25 },
          pageOffset: { x: 25, y: 75 }
        },
        documentSize: { width: 100, height: 100 }
      })
    ).toEqual({
      height: '25%',
      left: '25%',
      top: '75%',
      width: '50%'
    })
  })

  test('defaults missing rendered page offsets to the origin', () => {
    expect(getRenderedSvgPageOffset({})).toEqual({ x: 0, y: 0 })
  })
})
