import { describe, expect, test } from 'vitest'

import {
  createDefaultExportSettings,
  createTinymistExportCommand,
  createTinymistPreviewCommand,
  selectedPageIndexes,
  validateExportSettings
} from '../../src/export/model'

describe('export model', () => {
  test('maps PDF settings to the real Tinymist export command', () => {
    const settings = {
      ...createDefaultExportSettings('pdf'),
      pages: '1-3, 5',
      pdfVersion: '1.7',
      pdfValidator: 'a-2b',
      includePdfTags: false,
      creationTimestamp: '1720000000'
    }

    expect(createTinymistExportCommand(settings)).toEqual({
      command: 'tinymist.exportPdf',
      options: {
        pages: ['1-3', '5'],
        creationTimestamp: '1720000000',
        pdfStandard: ['1.7', 'a-2b'],
        noPdfTags: true
      }
    })
  })

  test('maps merged PNG settings without inventing an output path', () => {
    const settings = {
      ...createDefaultExportSettings('png'),
      pages: '2-4',
      mergePages: true,
      pageGap: '8pt',
      pageNumberTemplate: 'slide-{0p}',
      ppi: 192,
      fill: '#f8fafc'
    }

    expect(createTinymistExportCommand(settings)).toEqual({
      command: 'tinymist.exportPng',
      options: {
        pages: ['2-4'],
        pageNumberTemplate: 'slide-{0p}',
        merge: { gap: '8pt' },
        fill: '#f8fafc',
        ppi: 192
      }
    })
  })

  test('validates page ranges and required query selectors', () => {
    expect(
      validateExportSettings({
        ...createDefaultExportSettings('svg'),
        pages: '3-1'
      })
    ).toEqual({ pages: 'Page ranges must be positive and ordered.' })

    expect(
      validateExportSettings({
        ...createDefaultExportSettings('query'),
        querySelector: '   '
      })
    ).toEqual({ querySelector: 'A query selector is required.' })

    expect(
      validateExportSettings({
        ...createDefaultExportSettings('eval'),
        evalExpression: '   '
      })
    ).toEqual({ evalExpression: 'A Typst expression is required.' })
  })

  test('defaults Eval to a document-aware expression and JSON output', () => {
    expect(createDefaultExportSettings('eval')).toMatchObject({
      format: 'eval',
      evalExpression: 'query(heading)',
      evalFormat: 'json',
      evalOutputExtension: 'json',
      evalPretty: true
    })
  })

  test('uses real PNG export for a PDF visual preview', () => {
    expect(
      createTinymistPreviewCommand({
        ...createDefaultExportSettings('pdf'),
        pages: '2-3'
      })
    ).toEqual({
      command: 'tinymist.exportPng',
      options: {
        pages: ['2-3'],
        fill: '#ffffff',
        ppi: 96
      },
      previewKind: 'pages',
      mimeType: 'image/png'
    })
  })

  test('resolves page ranges to stable physical page indexes', () => {
    expect(selectedPageIndexes('', 4)).toEqual([0, 1, 2, 3])
    expect(selectedPageIndexes('3, 1-2, 2', 4)).toEqual([0, 1, 2])
    expect(() => selectedPageIndexes('2-5', 4)).toThrow(
      'outside this 4-page document'
    )
  })
})
