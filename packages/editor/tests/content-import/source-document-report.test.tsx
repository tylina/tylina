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
          receipt: {
            sourceName: 'mixed.pdf',
            sourceFormat: 'pdf',
            sourceBytes: 512,
            sourceSha256: 'a'.repeat(64),
            pageCount: 2,
            textCharacters: 19,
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
    expect(html).toContain('PDF 第 2 页没有可提取的文字层。')
    expect(html).toContain('1 个 PDF 页面需要另行进行 OCR。')
    expect(html).not.toContain('has no extractable text layer')
  })
})
