import { expect, test, vi } from 'vitest'
import { z } from 'zod'
import { createTylinaToolRegistry, TYLINA_MCP_TOOLS } from '@tylina/agent-tools/catalog'
import { ToolRegistry } from '@tylina/agent-tools/registry'
import type { TylinaMcpToolService } from '@tylina/agent-tools/contracts'
import {
  TYLINA_MCP_SOURCE_REVISION,
  TYLINA_MCP_SOURCE_REVISION_META_KEY
} from '@tylina/agent-tools/ports'
import { MAX_TYLINA_TOOL_TEXT_CODE_UNITS } from '@tylina/agent-tools/result-text'

test('portable function calling preserves the MCP schemas, default values, error receipt and image transport', async () => {
  const renderPage = vi.fn<TylinaMcpToolService['renderPage']>(async () => {
    const result = { valid: true as const, mainFile: 'main.typ',
      page: 1, ppi: 144, pageSizePoints: { width: 200, height: 200 },
      imageSizePixels: { width: 400, height: 400 }, mimeType: 'image/png' as const,
      pngBase64: 'AA==' }
    Object.defineProperty(result, TYLINA_MCP_SOURCE_REVISION, { value: 7 })
    return result
  })
  const importDocument = vi.fn<TylinaMcpToolService['importDocument']>(async () => ({
    status: 'written',
    source: 'source.pdf',
    destination: 'source.md',
    receipt: {
      sourceName: 'source.pdf',
      sourceFormat: 'pdf',
      sourceBytes: 3,
      pageCount: 1,
      textCharacters: 5,
      resourceCount: 0,
      resourceBytes: 0,
      requiresOcr: false
    },
    warnings: [],
    warningCount: 0,
    write: { applied: true, saved: true }
  }))
  const registry = createTylinaToolRegistry({ renderPage, importDocument,
    validateDocument: async () => ({ valid: false, mainFile: 'main.typ' }),
    semanticTargets: async () => ({ valid: false, mainFile: 'main.typ' }),
    readSkillResource: async ({ path }: Parameters<
      TylinaMcpToolService['readSkillResource']
    >[0]) => ({
      available: true as const,
      path,
      mediaType: 'text/markdown',
      bytes: 26,
      content: '# Music\nUse Scoryst first.'
    })
  } as unknown as TylinaMcpToolService)
  const definitions = registry.definitions()
  expect(definitions.every((tool) => tool.annotations.title.length <= 128)).toBe(true)
  expect(definitions.map((tool) => tool.name).sort()).toEqual(Object.values(TYLINA_MCP_TOOLS).sort())
  const definition = definitions.find((tool) => tool.name === TYLINA_MCP_TOOLS.renderPage)!
  expect('~standard' in definition.inputSchema).toBe(false)
  expect(definition.inputSchema).toMatchObject({ type: 'object', required: ['page'],
    properties: { ppi: { minimum: 12, maximum: 288, default: 72 }, page: { minimum: 1 } } })
  const exportDefinition = definitions.find((tool) => tool.name === TYLINA_MCP_TOOLS.exportDocument)!
  expect(exportDefinition.inputSchema).toMatchObject({
    properties: { ppi: { minimum: 12, maximum: 288, default: 144 } }
  })
  const inspectTemplate = definitions.find(
    (tool) => tool.name === TYLINA_MCP_TOOLS.inspectTemplate
  )!
  expect(inspectTemplate.description).toContain(
    'A package name, slug, or UI id is not an exact spec.'
  )
  expect(inspectTemplate.inputSchema).toMatchObject({
    properties: { include: { default: ['documentation'] } }
  })
  await expect(registry.call(TYLINA_MCP_TOOLS.renderPage, { page: 0 }))
    .rejects.toThrow('Invalid tool arguments. page: Too small')
  await expect(registry.call(TYLINA_MCP_TOOLS.renderPage, {
    page: 1,
    resolution: 288
  })).rejects.toThrow(/unrecognized|unknown/i)
  expect(renderPage).not.toHaveBeenCalled()
  const rendered = await registry.call(TYLINA_MCP_TOOLS.renderPage, { page: 1 })
  expect(renderPage).toHaveBeenCalledWith({ page: 1, ppi: 72 }, undefined)
  expect(rendered.content[0]).toEqual({
    type: 'text',
    text: 'Rendered page 1 of main.typ at 144 PPI.\nImage: 400×400 px; page: 200×200 pt.'
  })
  expect(rendered.content[0]).not.toHaveProperty('text', JSON.stringify(rendered.structuredContent))
  expect(rendered.content[1]).toEqual({ type: 'image', data: 'AA==', mimeType: 'image/png' })
  expect(rendered.structuredContent).not.toHaveProperty('pngBase64')
  expect(rendered.structuredContent).not.toHaveProperty('sourceRevision')
  expect(rendered._meta).toEqual({
    [TYLINA_MCP_SOURCE_REVISION_META_KEY]: 7
  })
  expect(await registry.call(TYLINA_MCP_TOOLS.validateDocument, {})).toMatchObject({ isError: true, structuredContent: { valid: false } })
  expect(await registry.call(TYLINA_MCP_TOOLS.semanticTargets, {})).toMatchObject({
    isError: true,
    structuredContent: { valid: false }
  })
  const skill = await registry.call(TYLINA_MCP_TOOLS.readSkillResource, {
    path: 'typst-music/SKILL.md'
  })
  expect(skill.isError).not.toBe(true)
  expect(skill.content).toEqual([{
    type: 'text',
    text: '# Music\nUse Scoryst first.'
  }])
  expect(skill.structuredContent).toMatchObject({
    available: true,
    path: 'typst-music/SKILL.md'
  })
  const imported = await registry.call(TYLINA_MCP_TOOLS.importDocument, {
    source: 'source.pdf',
    destination: 'source.md'
  })
  expect(importDocument).toHaveBeenCalledWith({
    source: 'source.pdf',
    destination: 'source.md',
    allowIncomplete: false
  }, undefined)
  expect(imported.structuredContent).toMatchObject({ status: 'written' })
  await expect(registry.call('unknown', {})).rejects.toThrow('Unknown Tylina tool')
})

test('invalid argument receipts use readable array paths and a bounded message', async () => {
  const registry = new ToolRegistry()
  registry.registerTool('example', {
    description: 'Example',
    inputSchema: z.object({ items: z.array(z.object({ field: z.string().max(1) })) }).strict(),
    annotations: {
      title: 'Example', readOnlyHint: true, destructiveHint: false,
      idempotentHint: true, openWorldHint: false
    }
  }, async () => ({ content: [{ type: 'text', text: 'ok' }] }))

  const error = await registry.call('example', {
    items: [{ field: 'x'.repeat(10_000) }],
    ['unknown-' + 'y'.repeat(10_000)]: true
  }).catch((value: unknown) => value)
  expect(error).toBeInstanceOf(Error)
  expect((error as Error).message).toContain('items[0].field')
  expect((error as Error).message.length).toBeLessThanOrEqual(4_096)
})

test('skill resource transport preserves short authored text but bounds long model content', async () => {
  const longContent = `# Skill\n\n${'x'.repeat(MAX_TYLINA_TOOL_TEXT_CODE_UNITS * 2)}`
  const registry = createTylinaToolRegistry({
    readSkillResource: async ({ path }: { path: string }) => ({
      available: true as const,
      path,
      mediaType: 'text/markdown',
      bytes: longContent.length,
      content: longContent
    }),
    validateDocument: async () => ({ valid: true, mainFile: 'main.typ' })
  } as unknown as TylinaMcpToolService)

  const result = await registry.call(TYLINA_MCP_TOOLS.readSkillResource, {
    path: 'typst-authoring/SKILL.md'
  })
  expect(result.content).toHaveLength(1)
  expect(result.content[0]?.type).toBe('text')
  const text = result.content[0]?.type === 'text' ? result.content[0].text : ''
  expect(text.length).toBeLessThanOrEqual(MAX_TYLINA_TOOL_TEXT_CODE_UNITS)
  expect(text).toContain('[Skill resource content truncated at the model result limit;')
  expect(result.structuredContent).toMatchObject({
    available: true,
    path: 'typst-authoring/SKILL.md',
    bytes: longContent.length
  })
  expect(result.structuredContent).not.toHaveProperty('content')
})
