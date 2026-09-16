import { micromark } from 'micromark'

import type { ExportFormatId } from '@tylina/editor-host/export'

const PREVIEW_POLICY = [
  "default-src 'none'",
  "img-src data: blob:",
  "style-src 'unsafe-inline'",
  'font-src data:',
  'media-src data: blob:'
].join('; ')

const DOCUMENT_STYLE = `
  :root { color-scheme: light; font-family: ui-sans-serif, system-ui, sans-serif; }
  body { box-sizing: border-box; max-width: 720px; margin: 0 auto; padding: 24px; color: #25282e; background: #fff; line-height: 1.6; }
  img, svg { max-width: 100%; height: auto; }
  pre, code { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  pre { overflow: auto; padding: 12px; border-radius: 5px; background: #f4f5f7; white-space: pre-wrap; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 6px 8px; border: 1px solid #d8dce3; text-align: left; }
  blockquote { margin-left: 0; padding-left: 14px; border-left: 3px solid #d8dce3; color: #5c626c; }
  a { color: #2868aa; }
`

export function canRenderExportTextPreview(format: ExportFormatId): boolean {
  return format === 'html' || format === 'markdown' || format === 'text' ||
    format === 'query' || format === 'eval'
}

export function createRenderedExportTextDocument({
  format,
  source
}: {
  format: ExportFormatId
  source: string
}): string | null {
  switch (format) {
    case 'html':
      return `${securityMeta()}${source}`
    case 'markdown':
      return createDocument(micromark(source), DOCUMENT_STYLE)
    case 'text':
      return createDocument(`<article>${escapeHtml(source)}</article>`, DOCUMENT_STYLE)
    case 'query':
    case 'eval':
      return createDocument(`<pre>${escapeHtml(source)}</pre>`, DOCUMENT_STYLE)
    case 'tex':
    case 'pdf':
    case 'png':
    case 'svg':
    case 'pptx-visual':
    case 'pptx-editable':
      return null
  }
}

function createDocument(body: string, style: string): string {
  return `<!doctype html><html><head>${securityMeta()}<style>${style}</style></head><body>${body}</body></html>`
}

function securityMeta(): string {
  return `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_POLICY}"><meta name="referrer" content="no-referrer">`
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}
