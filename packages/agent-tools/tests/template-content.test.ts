import { describe, expect, test } from 'vitest'
import { createHash } from 'node:crypto'
import { normalizePortableRelativePath } from '@tylina/templates/paths'
import { templateInspectionText, MAX_INSPECTION_TEXT_BYTES } from '@tylina/templates/inspection-content'
import { listTylinaMcpTemplates } from '@tylina/agent-tools/templates'

describe('portable template evidence', () => {
  test('treats filename Unicode, percent escapes and hashes as data while normalizing contained paths', () => {
    expect(normalizePortableRelativePath('./章节 #%/old/../%2e%2e.typ', 'file')).toBe('章节 #%/%2e%2e.typ')
    expect(normalizePortableRelativePath('./', 'directory', { allowRoot: true })).toBe('.')
    for (const path of ['../outside.typ', 'sub/../../outside.typ', '/tmp/file', 'C:/outside', '\\server\\share', 'file:///tmp/secret', 'https://example.com/file', 'null\0.typ']) {
      expect(() => normalizePortableRelativePath(path, 'file')).toThrow()
    }
  })
  test('keeps full byte provenance while truncating only at a UTF-8 boundary, including empty text', () => {
    const bytes = Buffer.from('a'.repeat(MAX_INSPECTION_TEXT_BYTES - 1) + '中文')
    const hash = createHash('sha256').update(bytes).digest('hex')
    expect(templateInspectionText({ path: 'README.md', mediaType: 'text/markdown', bytes: bytes.length, sha256: hash, prefix: bytes }))
      .toEqual({ path: 'README.md', mediaType: 'text/markdown', bytes: bytes.length, sha256: hash,
        content: 'a'.repeat(MAX_INSPECTION_TEXT_BYTES - 1), truncated: true })
    expect(templateInspectionText({ path: 'empty.typ', mediaType: 'text/x-typst', bytes: 0, sha256: '', prefix: new Uint8Array() }).content).toBe('')
    expect(() => templateInspectionText({ path: 'invalid.typ', mediaType: 'text/x-typst', bytes: 1, sha256: '', prefix: new Uint8Array([0xe4]) })).toThrow('UTF-8')
  })
  test('makes partial registry failure explicit without hiding the usable catalog', async () => {
    const result = await listTylinaMcpTemplates({ loadCatalog: async () => ({ templates: [], unavailableSources: ['typst-universe'] }),
      request: { query: 'exam', offset: 0, limit: 20 } })
    expect(result).toMatchObject({ available: true, matchedCount: 0, unavailableSources: ['typst-universe'] })
  })
})
