import { describe, expect, test } from 'vitest'

import {
  canRenderExportTextPreview,
  createRenderedExportTextDocument
} from '../../../../../packages/editor/src/export/text-preview'

describe('export text preview', () => {
  test('renders Markdown as a sandbox-ready HTML document without enabling raw HTML', () => {
    const document = createRenderedExportTextDocument({
      format: 'markdown',
      source: '# Heading\n\n**Strong**\n\n<script>alert(1)</script>\n'
    })

    expect(document).toContain('Content-Security-Policy')
    expect(document).toContain('<h1>Heading</h1>')
    expect(document).toContain('<strong>Strong</strong>')
    expect(document).not.toContain('<script>alert(1)</script>')
  })

  test('keeps the exact HTML export for iframe rendering and does not claim TeX rendering', () => {
    const source = '<!doctype html><html><body><h1>Exported</h1></body></html>'
    const document = createRenderedExportTextDocument({ format: 'html', source })

    expect(document).toContain('Content-Security-Policy')
    expect(document).toContain(source)
    expect(canRenderExportTextPreview('html')).toBe(true)
    expect(canRenderExportTextPreview('tex')).toBe(false)
    expect(createRenderedExportTextDocument({ format: 'tex', source: '\\documentclass{}' }))
      .toBeNull()
  })
})
