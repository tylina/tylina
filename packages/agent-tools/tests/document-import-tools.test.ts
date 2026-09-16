import { expect, test, vi } from 'vitest'

import { createTylinaMcpDocumentImportTool } from '@tylina/agent-tools/document-import-tools'
import type { TylinaMcpWorkspaceSnapshot } from '@tylina/agent-tools/ports'
import type { SourceIngestionResource } from '@tylina/document-formats/ingestion'

function setup(result: {
  markdown: string
  requiresOcr?: boolean
  resources?: SourceIngestionResource[]
}) {
  const sourcePath = '/workspace/source.pdf'
  const bytes = new Uint8Array([1, 2, 3])
  const snapshot: TylinaMcpWorkspaceSnapshot = {
    workspace: null,
    mainFileRelativePath: null,
    sourceFileCount: 0,
    resourceFileCount: 1,
    materializedResource: { path: sourcePath, bytes }
  }
  const loadSnapshot = vi.fn(async () => snapshot)
  const ingest = vi.fn(async () => ({
    markdown: result.markdown,
    resources: result.resources ?? [],
    warnings: result.requiresOcr
      ? [{ code: 'pdf-ocr-required', message: 'One page requires OCR.' }]
      : [],
    receipt: {
      sourceName: 'source.pdf',
      sourceFormat: 'pdf' as const,
      sourceBytes: bytes.byteLength,
      pageCount: 1,
      textCharacters: result.markdown.length,
      resourceCount: result.resources?.length ?? 0,
      resourceBytes: result.resources?.reduce(
        (total, resource) => total + resource.bytes.byteLength,
        0
      ) ?? 0,
      requiresOcr: result.requiresOcr ?? false
    }
  }))
  const fileCommand = vi.fn(async () => ({
    applied: true,
    saved: true,
    file: 'notes/source.md',
    sha256: 'b'.repeat(64)
  }))
  const importDocument = createTylinaMcpDocumentImportTool({
    rootPath: '/workspace',
    loadSnapshot,
    ingest,
    fileCommand,
    pdfOcrRuntimeAssets: {
      workerPath: '/assets/worker.js',
      corePath: '/assets/core',
      langPath: '/assets/lang',
      modelVersion: 'test-model'
    }
  })
  return { importDocument, loadSnapshot, ingest, fileCommand }
}

test('imports one exact binary snapshot through the canonical text transaction', async () => {
  const { importDocument, loadSnapshot, ingest, fileCommand } = setup({
    markdown: '# Imported\n'
  })
  const signal = new AbortController().signal

  const imported = await importDocument({
    source: 'source.pdf',
    destination: 'notes/source.md',
    allowIncomplete: false
  }, signal)
  expect(imported).toMatchObject({
    status: 'written',
    source: 'source.pdf',
    destination: 'notes/source.md',
    receipt: { requiresOcr: false },
    write: { applied: true, saved: true }
  })
  expect(imported.write).toEqual({ applied: true, saved: true })
  expect(loadSnapshot).toHaveBeenCalledWith({
    rootPath: '/workspace',
    mainFilePath: null,
    materializedResourceFilePath: '/workspace/source.pdf',
    signal
  })
  expect(ingest).toHaveBeenCalledWith(expect.objectContaining({
    name: 'source.pdf',
    bytes: new Uint8Array([1, 2, 3]),
    signal
  }))
  expect(fileCommand).toHaveBeenCalledWith({
    kind: 'file-command',
    tool: 'tylina_write_file',
    args: {
      file: 'notes/source.md',
      contents: '# Imported\n',
      expectedSha256: null
    }
  }, signal)
})

test('publishes imported Markdown and package resources in one internal transaction', async () => {
  const image = Uint8Array.from([0x89, 0x50, 0x4e, 0x47])
  const { importDocument, fileCommand } = setup({
    markdown: '![Evidence](tylina-import-resource://resource-1)\n',
    resources: [{
      id: 'resource-1',
      reference: 'tylina-import-resource://resource-1',
      sourcePart: 'word/media/evidence.png',
      suggestedName: 'evidence.png',
      mimeType: 'image/png',
      kind: 'image',
      bytes: image
    }]
  })

  await expect(importDocument({
    source: 'source.pdf',
    destination: 'notes/source.md',
    allowIncomplete: false
  })).resolves.toMatchObject({
    status: 'written',
    receipt: { resourceCount: 1, resourceBytes: image.byteLength }
  })

  expect(fileCommand).toHaveBeenCalledOnce()
  const command = (fileCommand.mock.calls as unknown[][])[0]?.[0]
  expect(command).toMatchObject({
    kind: 'file-command',
    tool: 'tylina_write_import',
    args: {
      file: 'notes/source.md',
      contents: expect.stringMatching(
        /^!\[Evidence\]\(\.\.\/assets\/evidence-[0-9a-f-]+\.png\)\n$/u
      ),
      expectedSha256: null,
      resources: [expect.objectContaining({
        file: expect.stringMatching(/^assets\/evidence-[0-9a-f-]+\.png$/u),
        contentsBase64: 'iVBORw==',
        resourceKind: 'image'
      })]
    }
  })
})

test('rejects invalid ingestion resources before the publication transaction', async () => {
  const { importDocument, fileCommand } = setup({
    markdown: '[](tylina-import-resource://resource-1)\n',
    resources: [{
      id: 'resource-1',
      reference: 'tylina-import-resource://resource-1',
      sourcePart: 'word/embeddings/empty.bin',
      suggestedName: 'empty.bin',
      mimeType: 'application/octet-stream',
      kind: 'other',
      bytes: new Uint8Array()
    }]
  })

  await expect(importDocument({
    source: 'source.pdf',
    destination: 'notes/source.md',
    allowIncomplete: false
  })).rejects.toThrow('empty or invalid resource')
  expect(fileCommand).not.toHaveBeenCalled()
})

test('replaces prefix-sharing resource references without corrupting later ids', async () => {
  const resources = Array.from({ length: 10 }, (_, index): SourceIngestionResource => {
    const id = `resource-${index + 1}`
    return {
      id,
      reference: `tylina-import-resource://${id}`,
      sourcePart: `word/media/image-${index + 1}.png`,
      suggestedName: `image-${index + 1}.png`,
      mimeType: 'image/png',
      kind: 'image',
      bytes: Uint8Array.of(index + 1)
    }
  })
  const { importDocument, fileCommand } = setup({
    markdown: resources.map((resource) => `![](${resource.reference})`).join('\n'),
    resources
  })

  await importDocument({
    source: 'source.pdf',
    destination: 'notes/source.md',
    allowIncomplete: false
  })

  const command = (fileCommand.mock.calls as unknown[][])[0]?.[0] as {
    args: { contents: string; resources: unknown[] }
  }
  expect(command.args.contents).not.toContain('tylina-import-resource:')
  expect(command.args.contents).not.toMatch(/\.png0\)/u)
  expect(command.args.resources).toHaveLength(10)
})

test('rejects orphaned resources instead of publishing unused files', async () => {
  const { importDocument, fileCommand } = setup({
    markdown: '# Imported\n',
    resources: [{
      id: 'resource-1',
      reference: 'tylina-import-resource://resource-1',
      sourcePart: 'word/media/image.png',
      suggestedName: 'image.png',
      mimeType: 'image/png',
      kind: 'image',
      bytes: Uint8Array.of(1)
    }]
  })

  await expect(importDocument({
    source: 'source.pdf',
    destination: 'notes/source.md',
    allowIncomplete: false
  })).rejects.toThrow('unreferenced resource')
  expect(fileCommand).not.toHaveBeenCalled()
})

test('requires a publisher before parsing a captured source', async () => {
  const sourcePath = '/workspace/source.pdf'
  const bytes = new Uint8Array([1, 2, 3])
  const importDocument = createTylinaMcpDocumentImportTool({
    rootPath: '/workspace',
    loadSnapshot: async () => ({
      workspace: null,
      mainFileRelativePath: null,
      sourceFileCount: 0,
      resourceFileCount: 1,
      materializedResource: { path: sourcePath, bytes }
    })
  })

  await expect(importDocument({
    source: 'source.pdf',
    destination: 'source.md',
    allowIncomplete: false
  })).rejects.toThrow('cannot publish workspace files')
})

test('does not publish an incomplete scan until the caller explicitly chooses a policy', async () => {
  const { importDocument, fileCommand } = setup({
    markdown: '',
    requiresOcr: true
  })

  await expect(importDocument({
    source: 'source.pdf',
    destination: 'source.md',
    allowIncomplete: false
  })).resolves.toMatchObject({
    status: 'ocr-required',
    receipt: { requiresOcr: true }
  })
  expect(fileCommand).not.toHaveBeenCalled()
})

test('binds OCR assets internally and verifies the ingestion worker receipt', async () => {
  const { importDocument, ingest, fileCommand } = setup({ markdown: 'Recognized\n' })
  await importDocument({
    source: 'source.pdf',
    destination: 'source.md',
    allowIncomplete: false,
    ocr: { languages: ['eng', 'chi_sim'], maxPages: 4, rasterPpi: 144 }
  })
  expect(ingest).toHaveBeenCalledWith(expect.objectContaining({
    ocr: {
      mode: 'missing-pages',
      languages: ['eng', 'chi_sim'],
      maxPages: 4,
      rasterPpi: 144,
      runtimeAssets: expect.objectContaining({ modelVersion: 'test-model' })
    }
  }))

  ingest.mockResolvedValueOnce({
    markdown: 'Changed\n',
    resources: [],
    warnings: [],
    receipt: {
      sourceName: 'source.pdf',
      sourceFormat: 'pdf',
      sourceBytes: 4,
      pageCount: 1,
      textCharacters: 8,
      resourceCount: 0,
      resourceBytes: 0,
      requiresOcr: false
    }
  })
  await expect(importDocument({
    source: 'source.pdf',
    destination: 'changed.md',
    allowIncomplete: false
  })).rejects.toThrow('receipt does not match')
  expect(fileCommand).toHaveBeenCalledTimes(1)
})

test('does not publish an ingestion result after cancellation', async () => {
  const { importDocument, ingest, fileCommand } = setup({ markdown: 'Too late\n' })
  const controller = new AbortController()
  ingest.mockImplementationOnce(async () => {
    controller.abort(new Error('Cancelled import'))
    return {
      markdown: 'Too late\n',
      resources: [],
      warnings: [],
      receipt: {
        sourceName: 'source.pdf',
        sourceFormat: 'pdf' as const,
        sourceBytes: 3,
        pageCount: 1,
        textCharacters: 9,
        resourceCount: 0,
        resourceBytes: 0,
        requiresOcr: false
      }
    }
  })

  await expect(importDocument({
    source: 'source.pdf',
    destination: 'source.md',
    allowIncomplete: false
  }, controller.signal)).rejects.toThrow('Cancelled import')
  expect(fileCommand).not.toHaveBeenCalled()
})
