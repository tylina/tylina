import { describe, expect, test } from 'vitest'

import {
  createTypstPageOverlayStyle,
  createTypstPreviewDocumentSize,
  createTypstPreviewStackStyle,
  createTypstSlidesPageOverlayStyle,
  createTypstSlidesPreviewStackStyle,
  createTypstSlidesSvgRootStyle,
  getRenderedSvgPageOffset
} from '../../../../../packages/editor/src/preview/geometry'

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

  test('fits one slide while cropping the shared incremental SVG to its real page offset', () => {
    const page = {
      pageSize: { width: 160, height: 90 },
      pageOffset: { x: 20, y: 185 }
    }

    expect(createTypstSlidesPreviewStackStyle(page)).toEqual({
      '--slides-page-aspect': 160 / 90,
      aspectRatio: '160 / 90'
    })
    expect(createTypstSlidesSvgRootStyle({
      page,
      documentSize: { width: 200, height: 400 }
    })).toEqual({
      left: '-12.5%',
      top: `${(-185 / 90) * 100}%`,
      width: '125%'
    })
    expect(createTypstSlidesPageOverlayStyle()).toEqual({
      height: '100%',
      left: '0%',
      top: '0%',
      width: '100%'
    })
  })
})
