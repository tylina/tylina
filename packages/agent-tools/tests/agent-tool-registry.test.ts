import { expect, test, vi } from 'vitest'
import { createTylinaToolRegistry, TYLINA_MCP_TOOLS } from '@tylina/agent-tools/catalog'
import type { TylinaMcpToolService } from '@tylina/agent-tools/contracts'

test('portable function calling preserves the MCP schemas, default values, error receipt and image transport', async () => {
  const renderPage = vi.fn<TylinaMcpToolService['renderPage']>(async () => ({ valid: true, mainFile: 'main.typ',
    mainFileSha256: 'source', page: 1, ppi: 144, pageSizePoints: { width: 200, height: 200 },
    imageSizePixels: { width: 400, height: 400 }, mimeType: 'image/png', imageSha256: 'image', pngBase64: 'AA==' }))
  const importDocument = vi.fn<TylinaMcpToolService['importDocument']>(async () => ({
    status: 'written',
    source: 'source.pdf',
    destination: 'source.md',
    receipt: {
      sourceName: 'source.pdf',
      sourceFormat: 'pdf',
      sourceBytes: 3,
      sourceSha256: 'a'.repeat(64),
      pageCount: 1,
      textCharacters: 5,
      resourceCount: 0,
      resourceBytes: 0,
      requiresOcr: false
    },
    warnings: [],
    warningCount: 0,
    write: { applied: true }
  }))
  const registry = createTylinaToolRegistry({ renderPage, importDocument,
    validateDocument: async () => ({ valid: false, mainFile: 'main.typ' }) } as unknown as TylinaMcpToolService)
  const definitions = registry.definitions()
  expect(definitions.every((tool) => tool.annotations.title.length <= 128)).toBe(true)
  expect(definitions.map((tool) => tool.name).sort()).toEqual(Object.values(TYLINA_MCP_TOOLS).sort())
  const definition = definitions.find((tool) => tool.name === TYLINA_MCP_TOOLS.renderPage)!
  expect(definition.inputSchema).toMatchObject({ type: 'object', required: ['page'],
    properties: { ppi: { minimum: 12, maximum: 288, default: 144 }, page: { minimum: 1 } } })
  await expect(registry.call(TYLINA_MCP_TOOLS.renderPage, { page: 0 })).rejects.toThrow()
  expect(renderPage).not.toHaveBeenCalled()
  const rendered = await registry.call(TYLINA_MCP_TOOLS.renderPage, { page: 1 })
  expect(renderPage).toHaveBeenCalledWith({ page: 1, ppi: 144 }, undefined)
  expect(rendered.content[0]).toEqual({ type: 'text', text: 'Page 1 · main.typ · 400 × 400 px' })
  expect(rendered.content[1]).toEqual({ type: 'image', data: 'AA==', mimeType: 'image/png' })
  expect(rendered.structuredContent).not.toHaveProperty('pngBase64')
  expect(await registry.call(TYLINA_MCP_TOOLS.validateDocument, {})).toMatchObject({ isError: true, structuredContent: { valid: false } })
  const imported = await registry.call(TYLINA_MCP_TOOLS.importDocument, {
    source: 'source.pdf',
    expectedSourceSha256: 'a'.repeat(64),
    destination: 'source.md',
    expectedDestinationSha256: null
  })
  expect(importDocument).toHaveBeenCalledWith({
    source: 'source.pdf',
    expectedSourceSha256: 'a'.repeat(64),
    destination: 'source.md',
    expectedDestinationSha256: null,
    allowIncomplete: false
  }, undefined)
  expect(imported.structuredContent).toMatchObject({ status: 'written' })
  await registry.call(TYLINA_MCP_TOOLS.importDocument, {
    source: 'source.pdf',
    destination: 'source.md',
    expectedDestinationSha256: null
  })
  expect(importDocument).toHaveBeenLastCalledWith({
    source: 'source.pdf',
    destination: 'source.md',
    expectedDestinationSha256: null,
    allowIncomplete: false
  }, undefined)
  await expect(registry.call('unknown', {})).rejects.toThrow('Unknown Tylina tool')
})
