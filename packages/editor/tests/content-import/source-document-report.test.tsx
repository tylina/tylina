import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'

import { SourceDocumentReport } from '../../src/content-import/source-document-report'

describe('source document import report', () => {
  test('renders structured binary-ingestion warnings in the active locale', () => {
    const html = renderToStaticMarkup(
      <SourceDocumentReport
        locale="zh-CN"
        ingestion={{
          markdown: 'Readable evidence.\n',
          resources: [],
          receipt: {
            sourceName: 'mixed.pdf',
            sourceFormat: 'pdf',
            sourceBytes: 512,
            sourceSha256: 'a'.repeat(64),
            pageCount: 2,
            textCharacters: 19,
            resourceCount: 0,
            resourceBytes: 0,
            requiresOcr: true
          },
          warnings: [{
            code: 'pdf-page-without-text',
            message: 'PDF page 2 has no extractable text layer.',
            page: 2,
            count: 1
          }, {
            code: 'pdf-ocr-required',
            message: '1 PDF page(s) require a separate OCR pass.',
            count: 1
          }]
        }}
      />
    )

    expect(html).toContain('mixed.pdf')
    expect(html).toContain('PDF · 2 页 · 19 个字符')
    expect(html).toContain('512 B')
    expect(html).toContain('SHA-256 aaaaaaaaaaaa…')
    expect(html).toContain('PDF 第 2 页没有可提取或可识别的文字。')
    expect(html).toContain('1 个 PDF 页面仍需 OCR 或人工转写。')
    expect(html).not.toContain('has no extractable text layer')
  })

  test('shows OCR controls and provenance without claiming unresolved pages are complete', () => {
    const html = renderToStaticMarkup(
      <SourceDocumentReport
        locale="en"
        ingestion={{
          markdown: 'Recovered scan.\n',
          resources: [],
          receipt: {
            sourceName: 'scan.pdf',
            sourceFormat: 'pdf',
            sourceBytes: 1_024,
            sourceSha256: 'b'.repeat(64),
            pageCount: 2,
            textCharacters: 16,
            resourceCount: 0,
            resourceBytes: 0,
            requiresOcr: true,
            ocr: {
              provider: 'tesseract.js',
              providerVersion: '7.0.0',
              modelVersion: '@tesseract.js-data/*@1.0.0/4.0.0_best_int',
              languages: ['eng'],
              rasterPpi: 144,
              attemptedPages: 1,
              recognizedPages: 1,
              averageConfidence: 87
            }
          },
          warnings: []
        }}
        ocrControl={{
          languages: ['eng'],
          pending: false,
          onLanguagesChange: () => undefined,
          onRecognize: () => undefined
        }}
      />
    )

    expect(html).toContain('tesseract.js 7.0.0')
    expect(html).toContain('87% average confidence')
    expect(html).toContain('Recognize scanned pages')
    expect(html).toContain('Recognition stays on this device')
    expect(html).toContain('Some pages have no extractable text layer')
  })
})
