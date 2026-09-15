import { describe, expect, test, vi } from 'vitest'

import { prepareSourceDocumentResources } from '../../src/content-import/source-resources'

describe('source document resource preparation', () => {
  test('allocates workspace paths and replaces only owned opaque references', () => {
    vi.spyOn(crypto, 'randomUUID').mockReturnValue(
      '00000000-0000-4000-8000-000000000001'
    )
    const prepared = prepareSourceDocumentResources({
      rootPath: '/workspace',
      target: {
        surface: 'document',
        filePath: '/workspace/notes/import.md',
        startOffset: 0,
        endOffset: 0,
        expectedSource: '',
        expectedRevision: 1
      },
      ingestion: ingestionFixture()
    })

    expect(prepared.text).toBe(
      '![Evidence](../assets/evidence-00000000-0000-4000-8000-000000000001.png)\n'
    )
    expect(prepared.resources).toEqual([expect.objectContaining({
      relativePath: '../assets/evidence-00000000-0000-4000-8000-000000000001.png',
      resource: expect.objectContaining({ kind: 'image' })
    })])
  })

  test('does not allow resource-bearing imports into Preamble', () => {
    expect(() => prepareSourceDocumentResources({
      rootPath: '/workspace',
      target: {
        surface: 'preamble',
        filePath: '/workspace/main.typ',
        startOffset: 0,
        endOffset: 0,
        expectedSource: '',
        expectedRevision: 1
      },
      ingestion: ingestionFixture()
    })).toThrow('only in Document or Source')
  })
})

function ingestionFixture() {
  return {
    markdown: '![Evidence](tylina-import-resource://resource-1)\n',
    resources: [{
      id: 'resource-1',
      reference: 'tylina-import-resource://resource-1',
      sourcePart: 'word/media/evidence.png',
      suggestedName: 'evidence.png',
      mimeType: 'image/png',
      kind: 'image' as const,
      bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47])
    }],
    warnings: [],
    receipt: {
      sourceName: 'source.docx',
      sourceFormat: 'docx' as const,
      sourceBytes: 4,
      sourceSha256: 'a'.repeat(64),
      textCharacters: 56,
      resourceCount: 1,
      resourceBytes: 4,
      requiresOcr: false
    }
  }
}
