import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, test } from 'vitest'

import {
  createEditablePptx,
  createVisualPptx,
  type PresentationExportModel
} from '../src/presentation/index'
import { createVisualPresentationPage } from '../src/presentation/png-page'

const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

describe('portable PPTX export', () => {
  test('derives physical slide geometry from an exact PNG page', () => {
    expect(createVisualPresentationPage({
      pageIndex: 0,
      pngBase64: PNG_1X1,
      ppi: 72
    })).toEqual({
      pageIndex: 0,
      width: 1,
      height: 1,
      pngBase64: PNG_1X1
    })
    expect(() => createVisualPresentationPage({
      pageIndex: 0,
      pngBase64: btoa('not a png'),
      ppi: 72
    })).toThrow('invalid PNG')
  })

  test('creates a visual-fidelity deck with one image per slide and notes', async () => {
    const result = await createVisualPptx({
      title: 'Visual Deck',
      pages: [
        { pageIndex: 0, width: 960, height: 540, pngBase64: PNG_1X1 },
        { pageIndex: 1, width: 960, height: 540, pngBase64: PNG_1X1 }
      ],
      notesByPageIndex: new Map([[0, 'Explain the evidence.']])
    })
    const files = unzipSync(result.bytes)

    expect(strFromU8(files['ppt/presentation.xml'])).toContain('<p:sldId')
    expect(Object.keys(files).filter((name) => name.startsWith('ppt/slides/slide')))
      .toHaveLength(2)
    expect(Object.keys(files).some((name) => name.startsWith('ppt/media/image'))).toBe(true)
    expect(Object.entries(files).some(([name, bytes]) =>
      name.startsWith('ppt/notesSlides/notesSlide') &&
      strFromU8(bytes).includes('Explain the evidence.'))).toBe(true)
    expect(result).toMatchObject({
      pageCount: 2,
      editableTextCount: 0,
      editableShapeCount: 0,
      editableLinkCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0
    })
  })

  test('creates editable text over a non-text vector background without duplicating text', async () => {
    const model: PresentationExportModel = {
      pages: [{
        pageIndex: 0,
        width: 960,
        height: 540,
        nonTextSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540">
          <path d="M10 10 L30 10 L30 30 Z" fill="#f5f5f5"/>
          <path d="M40 10 L60 10 L60 30 Z" fill="#445566" filter="url(#shadow)"/>
        </svg>`,
        nonTextPngBase64: PNG_1X1,
        elements: [{
          kind: 'rectangle',
          x: 40,
          y: 36,
          width: 480,
          height: 84,
          fillColor: '#abcdef'
        }, {
          kind: 'text',
          x: 72,
          y: 54,
          width: 420,
          height: 48,
          text: 'Editable evidence',
          fontFamily: 'Arial',
          fontSize: 28,
          color: '#123456',
          bold: true,
          italic: false
        }, {
          kind: 'link',
          x: 72,
          y: 54,
          width: 420,
          height: 48,
          url: 'https://example.com/evidence'
        }, {
          kind: 'slideLink',
          x: 72,
          y: 110,
          width: 160,
          height: 30,
          pageIndex: 1
        }],
        fallbackTextCount: 1,
        fallbackShapeCount: 2
      }, {
        pageIndex: 1,
        width: 960,
        height: 540,
        nonTextSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540"/>',
        nonTextPngBase64: PNG_1X1,
        elements: [],
        fallbackTextCount: 0,
        fallbackShapeCount: 0
      }],
      fonts: ['Arial'],
      editableTextCount: 1,
      editableShapeCount: 1,
      fallbackTextCount: 1,
      fallbackShapeCount: 2,
      warnings: [
        'One transformed run stayed in the vector background.',
        'Two complex shapes stayed in the vector background.'
      ]
    }
    const result = await createEditablePptx({ title: 'Editable Deck', model })
    const files = unzipSync(result.bytes)
    const slide = strFromU8(files['ppt/slides/slide1.xml'])
    const background = Object.entries(files).find(([name]) =>
      name.startsWith('ppt/media/typ2pptx-residual-') && name.endsWith('.svg'))

    expect(slide).toContain('Editable evidence')
    expect(slide).toContain('123456')
    expect(slide).toContain('Editable Typst rectangle')
    expect(slide).toContain('ABCDEF')
    expect(slide).toContain('<a:custGeom>')
    expect(slide).not.toContain('One transformed run')
    expect(background && strFromU8(background[1])).not.toContain('Editable evidence')
    expect(Object.keys(files).some((name) =>
      name.startsWith('ppt/media/image-') && name.endsWith('.png'))).toBe(true)
    expect(slide).toContain('asvg:svgBlip')
    expect(strFromU8(files['ppt/slides/_rels/slide1.xml.rels'])).toContain(
      'https://example.com/evidence'
    )
    expect(slide).toContain('ppaction://hlinksldjump')
    expect(strFromU8(files['ppt/slides/_rels/slide1.xml.rels'])).toContain(
      'Target="slide2.xml"'
    )
    expect(result).toMatchObject({
      pageCount: 2,
      editableTextCount: 1,
      editableShapeCount: 2,
      editableLinkCount: 2,
      fallbackTextCount: 1,
      fallbackShapeCount: 2,
      nativeVectorShapeCount: 1,
      warnings: [
        ...model.warnings,
        'Some clipped, masked, or filtered SVG content remains in the fallback layer.'
      ]
    })
  })

  test('rejects mixed page sizes instead of silently cropping slides', async () => {
    await expect(createVisualPptx({
      title: 'Mixed',
      pages: [
        { pageIndex: 0, width: 960, height: 540, pngBase64: PNG_1X1 },
        { pageIndex: 1, width: 720, height: 540, pngBase64: PNG_1X1 }
      ]
    })).rejects.toThrow('same page size')
  })

  test('omits internal links whose target slide is outside the exported page set', async () => {
    const result = await createEditablePptx({
      title: 'Selected page',
      model: {
        pages: [{
          pageIndex: 3,
          width: 960,
          height: 540,
          nonTextSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540"/>',
          nonTextPngBase64: PNG_1X1,
          elements: [{
            kind: 'slideLink', x: 10, y: 10, width: 100, height: 30, pageIndex: 4
          }],
          fallbackTextCount: 0,
          fallbackShapeCount: 0
        }],
        fonts: [],
        editableTextCount: 0,
        editableShapeCount: 0,
        fallbackTextCount: 0,
        fallbackShapeCount: 0,
        warnings: []
      }
    })
    const files = unzipSync(result.bytes)

    expect(strFromU8(files['ppt/slides/slide1.xml'])).not.toContain('hlinksldjump')
    expect(result.warnings).toEqual([
      'Omitted 1 internal link(s) whose target pages are not included in this PPTX.'
    ])
  })
})
