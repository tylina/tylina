import {
  Client,
  InMemoryTransport
} from '@modelcontextprotocol/client'
import { describe, expect, test, vi } from 'vitest'

import {
  createTylinaMcpServer
} from '../../../src/main/workspace-agent/tylina-mcp-server'
import type {
  TylinaMcpToolService
} from '../../../src/main/workspace-agent/tylina-mcp-tools'

describe('Tylina MCP server', () => {
  test('advertises and executes bounded read-only document tools', async () => {
    const tools = {
      workspaceInfo: vi.fn(async () => ({
        root: '/workspace',
        mainFile: 'main.typ',
        mainFileAvailable: true,
        sourceFileCount: 1,
        resourceFileCount: 0
      })),
      validateDocument: vi.fn(async () => ({
        valid: true,
        mainFile: 'main.typ'
      })),
      documentOutline: vi.fn(async () => ({
        valid: true as const,
        mainFile: 'main.typ',
        mainFileSha256: 'source-sha256',
        scope: 'main-file' as const,
        headingCount: 1,
        headings: [{
          level: 1,
          title: 'Introduction',
          location: {
            file: 'main.typ',
            start: { line: 1, column: 1 },
            end: { line: 1, column: 15 }
          }
        }]
      })),
      semanticTargets: vi.fn(async () => ({
        valid: true as const,
        mainFile: 'main.typ',
        mainFileSha256: 'main-sha256',
        sourceFile: 'chapter.typ',
        sourceFileSha256: 'source-sha256',
        scope: 'source-file' as const,
        targetCount: 1,
        targets: [{
          kind: 'figure' as const,
          preview: '#figure([Result])',
          location: {
            file: 'chapter.typ',
            start: { line: 8, column: 1 },
            end: { line: 8, column: 19 }
          }
        }]
      })),
      listTemplates: vi.fn(async () => ({
        available: true as const,
        source: 'typst-universe-preview' as const,
        sourceUrl: 'https://packages.typst.org/preview/index.json' as const,
        catalogCount: 1,
        matchedCount: 1,
        offset: 0,
        limit: 5,
        returnedCount: 1,
        templates: [{
          spec: '@preview/clean-paper:1.0.0',
          namespace: 'preview',
          name: 'clean-paper',
          version: '1.0.0',
          authors: ['Ada'],
          license: 'MIT',
          description: 'A clean paper.',
          repository: '',
          keywords: ['paper'],
          categories: ['paper'],
          disciplines: [],
          updatedAt: 1,
          template: {
            path: 'template',
            entrypoint: 'main.typ'
          },
          thumbnailUrl: null
        }]
      })),
      readSkillResource: vi.fn(async () => ({
        available: true as const,
        path: 'typst-slides-simple/SKILL.md',
        mediaType: 'text/markdown' as const,
        bytes: 20,
        sha256: 'skill-sha256',
        content: '# Quick Typst Slides\n'
      })),
      renderSummary: vi.fn(async () => ({
        valid: true,
        mainFile: 'main.typ',
        pageCount: 1,
        pages: [{ page: 1, width: 595, height: 842 }]
      })),
      renderOverview: vi.fn(async () => ({
        valid: true as const,
        mainFile: 'main.typ',
        mainFileSha256: 'source-sha256',
        totalPageCount: 2,
        startPage: 1,
        requestedPageCount: 6,
        returnedPageCount: 2,
        ppi: 48,
        pages: [
          {
            page: 1,
            pageSizePoints: { width: 595, height: 842 },
            imageSizePixels: { width: 397, height: 561 },
            mimeType: 'image/png' as const,
            imageSha256: 'overview-image-1',
            pngBase64: 'iVBORw0KGgo='
          },
          {
            page: 2,
            pageSizePoints: { width: 595, height: 842 },
            imageSizePixels: { width: 397, height: 561 },
            mimeType: 'image/png' as const,
            imageSha256: 'overview-image-2',
            pngBase64: 'iVBORw0KGgs='
          }
        ]
      })),
      renderPage: vi.fn(async () => ({
        valid: true as const,
        mainFile: 'main.typ',
        mainFileSha256: 'source-sha256',
        page: 1,
        ppi: 144,
        pageSizePoints: { width: 595, height: 842 },
        imageSizePixels: { width: 1190, height: 1684 },
        mimeType: 'image/png' as const,
        imageSha256: 'image-sha256',
        pngBase64: 'iVBORw0KGgo='
      })),
      dispose: vi.fn()
    } satisfies TylinaMcpToolService
    const server = createTylinaMcpServer({ tools, version: 'test' })
    const client = new Client({ name: 'test-client', version: 'test' })
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair()

    try {
      await Promise.all([
        server.connect(serverTransport),
        client.connect(clientTransport)
      ])
      const listed = await client.listTools()
      expect(listed.tools.map((tool) => tool.name)).toEqual([
        'tylina_workspace_info',
        'tylina_list_templates',
        'tylina_read_skill_resource',
        'tylina_validate_document',
        'tylina_document_outline',
        'tylina_semantic_targets',
        'tylina_render_summary',
        'tylina_render_overview',
        'tylina_render_page'
      ])
      expect(listed.tools.find((tool) => tool.name === 'tylina_validate_document'))
        .toMatchObject({
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false
        }
      })
      expect(listed.tools.find((tool) => tool.name === 'tylina_list_templates'))
        .toMatchObject({
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true
          }
        })
      await expect(client.callTool({
        name: 'tylina_list_templates',
        arguments: {
          query: 'paper',
          category: 'paper',
          limit: 5
        }
      })).resolves.toMatchObject({
        structuredContent: {
          available: true,
          source: 'typst-universe-preview',
          matchedCount: 1,
          returnedCount: 1,
          templates: [{
            spec: '@preview/clean-paper:1.0.0',
            name: 'clean-paper'
          }]
        }
      })
      expect(tools.listTemplates).toHaveBeenCalledWith({
        query: 'paper',
        category: 'paper',
        offset: 0,
        limit: 5
      })
      const skillResource = await client.callTool({
        name: 'tylina_read_skill_resource',
        arguments: {
          path: 'typst-slides-simple/SKILL.md'
        }
      })
      expect(skillResource).toMatchObject({
        content: [{
          type: 'text',
          text: '# Quick Typst Slides\n'
        }],
        structuredContent: {
          available: true,
          path: 'typst-slides-simple/SKILL.md'
        }
      })
      expect(skillResource.structuredContent).not.toHaveProperty('content')
      expect(tools.readSkillResource).toHaveBeenCalledWith({
        path: 'typst-slides-simple/SKILL.md'
      })
      await expect(client.callTool({
        name: 'tylina_validate_document',
        arguments: {}
      })).resolves.toMatchObject({
        structuredContent: {
          valid: true,
          mainFile: 'main.typ'
        }
      })
      expect(tools.validateDocument).toHaveBeenCalledOnce()
      await expect(client.callTool({
        name: 'tylina_document_outline',
        arguments: {}
      })).resolves.toMatchObject({
        structuredContent: {
          valid: true,
          mainFile: 'main.typ',
          scope: 'main-file',
          headingCount: 1,
          headings: [{
            level: 1,
            title: 'Introduction'
          }]
        }
      })
      expect(tools.documentOutline).toHaveBeenCalledOnce()
      await expect(client.callTool({
        name: 'tylina_semantic_targets',
        arguments: {
          file: 'chapter.typ',
          kinds: ['figure']
        }
      })).resolves.toMatchObject({
        structuredContent: {
          valid: true,
          sourceFile: 'chapter.typ',
          scope: 'source-file',
          targetCount: 1,
          targets: [{
            kind: 'figure',
            preview: '#figure([Result])'
          }]
        }
      })
      expect(tools.semanticTargets).toHaveBeenCalledWith({
        file: 'chapter.typ',
        kinds: ['figure']
      })
      await expect(client.callTool({
        name: 'tylina_render_overview',
        arguments: {}
      })).resolves.toMatchObject({
        content: [
          { type: 'text' },
          {
            type: 'image',
            data: 'iVBORw0KGgo=',
            mimeType: 'image/png'
          },
          {
            type: 'image',
            data: 'iVBORw0KGgs=',
            mimeType: 'image/png'
          }
        ],
        structuredContent: {
          valid: true,
          totalPageCount: 2,
          startPage: 1,
          returnedPageCount: 2,
          ppi: 48,
          pages: [
            { page: 1, imageSha256: 'overview-image-1' },
            { page: 2, imageSha256: 'overview-image-2' }
          ]
        }
      })
      expect(tools.renderOverview).toHaveBeenCalledWith({
        startPage: 1,
        pageCount: 6,
        ppi: 48
      })
      await expect(client.callTool({
        name: 'tylina_render_page',
        arguments: { page: 1 }
      })).resolves.toMatchObject({
        content: [
          { type: 'text' },
          {
            type: 'image',
            data: 'iVBORw0KGgo=',
            mimeType: 'image/png'
          }
        ],
        structuredContent: {
          valid: true,
          mainFile: 'main.typ',
          page: 1,
          ppi: 144,
          imageSha256: 'image-sha256'
        }
      })
      expect(tools.renderPage).toHaveBeenCalledWith({ page: 1, ppi: 144 })
    } finally {
      await client.close()
      await server.close()
    }
  })
})
