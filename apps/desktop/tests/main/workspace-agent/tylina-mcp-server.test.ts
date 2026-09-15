import { TYLINA_COMMANDS } from '@tylina/agent-tools/commands'
import {
  Client,
  InMemoryTransport
} from '@modelcontextprotocol/client'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, test, vi } from 'vitest'

import {
  createTylinaMcpServer,
  TYLINA_MCP_TOOL_NAMES
} from '../../../src/main/workspace-agent/tylina-mcp-server'
import type {
  TylinaMcpToolService
} from '../../../src/main/workspace-agent/tylina-mcp-tools'

describe('Tylina MCP server', () => {
  test('keeps the consolidated MCP contract aligned with every tool name', async () => {
    const contractPath = fileURLToPath(new URL(
      '../../../../../docs/agents/mcp-tools.md',
      import.meta.url
    ))
    const contract = await readFile(contractPath, 'utf8')
    for (const name of TYLINA_MCP_TOOL_NAMES) {
      expect(contract).toContain(`\`${name}\``)
    }
  })

  test('advertises read tools and bounded app-controlled actions', async () => {
    const tools = {
      presenterControl: vi.fn(),
      viewState: vi.fn(), setView: vi.fn(),
      editorContext: vi.fn(async () => ({ mainFile: 'main.typ', activeFile: 'main.typ', mode: 'document' as const,
        surface: 'document' as const, revision: 0, selectionStatus: 'none' as const, selection: null })),
      workspaceInfo: vi.fn(async () => ({
        root: '/workspace',
        mainFile: 'main.typ',
        mainFileAvailable: true,
        sourceFileCount: 1,
        resourceFileCount: 0,
        fileCountsScope: 'known' as const,
        skillsRoot: '/skills',
        bundledSlideThemesRoot: '/skills/_shared/slides/themes'
      })),
      toolRuntime: vi.fn(async () => ({
        workspaceRoot: '/workspace',
        skillsRoot: '/skills',
        status: 'ready' as const,
        uvExecutable: '/usr/local/bin/uv',
        uvSource: 'system' as const,
        environment: {
          UV_CACHE_DIR: '/runtime/cache'
        }
      })),
      setMainFile: vi.fn(async () => ({
        valid: true as const,
        previousMainFile: 'main.typ',
        mainFile: 'slides.typ'
      })),
      exportDocument: vi.fn(async () => ({
        format: 'pdf' as const,
        mainFile: 'slides.typ',
        paths: ['exports/slides.pdf']
      })),
      importDocument: vi.fn(async () => ({
        status: 'written' as const,
        source: 'source.pdf',
        destination: 'source.md',
        receipt: {
          sourceName: 'source.pdf',
          sourceFormat: 'pdf' as const,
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
      })),
      validateDocument: vi.fn<TylinaMcpToolService['validateDocument']>(
        async () => ({
          valid: true,
          mainFile: 'main.typ'
        })
      ),
      evaluateDocument: vi.fn(async () => ({
        valid: true as const,
        mainFile: 'main.typ',
        mainFileSha256: 'source-sha256',
        value: 2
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
        source: 'tylina-template-registry' as const,
        sourceUrl: 'https://packages.typst.org/preview/index.json' as const,
        catalogCount: 1,
        matchedCount: 1,
        offset: 0,
        limit: 5,
        returnedCount: 1,
        templates: [{
          source: 'typst-universe' as const,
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
      inspectTemplate: vi.fn(async () => ({
        available: true as const,
        template: {
          source: 'typst-universe' as const,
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
          template: { path: 'template', entrypoint: 'main.typ' },
          thumbnailUrl: null
        },
        documentation: null,
        entrypoint: {
          path: 'main.typ',
          mediaType: 'text/x-typst' as const,
          bytes: 8,
          sha256: 'entry-sha256',
          content: '= Paper\n',
          truncated: false
        },
        thumbnail: {
          path: 'thumbnail.png',
          mimeType: 'image/png',
          bytes: 8,
          sha256: 'thumbnail-sha256',
          base64: 'iVBORw0KGgo='
        }
      })),
      materializeTemplate: vi.fn(async () => ({
        available: true as const,
        template: {
          source: 'tylina-slides' as const,
          spec: 'tylina:slides/rich/amber-glass@4.0',
          name: 'Amber Glass',
          version: '4.0'
        },
        destination: 'themes/amber-glass',
        entrypoint: 'themes/amber-glass/demo.typ',
        relocated: true,
        createdFiles: [
          'themes/amber-glass/demo.typ',
          'themes/amber-glass/template.typ'
        ],
        unchangedFiles: [],
        avoidedConflicts: ['demo.typ']
      })),
      listPackages: vi.fn(async () => ({
        available: true as const,
        source: 'typst-universe' as const,
        sourceUrl: 'https://packages.typst.org/preview/index.json',
        catalogCount: 1,
        matchedCount: 1,
        offset: 0,
        limit: 12,
        returnedCount: 1,
        packages: []
      })),
      searchImages: vi.fn(async () => ({
        available: true as const,
        source: 'openverse' as const,
        sourceUrl: 'https://openverse.org/',
        query: 'diagram',
        licensePolicy: 'adaptable' as const,
        licenseReviewRequired: true as const,
        page: 1,
        pageCount: 0,
        matchedCount: 0,
        returnedCount: 0,
        omittedCount: 0,
        results: []
      })),
      importImage: vi.fn(async () => ({
        status: 'written' as const,
        source: 'openverse' as const,
        sourceUrl: 'https://openverse.org/',
        id: '93d7039b-2a78-41d0-b122-423e428e91ce',
        destination: 'assets/diagram.png',
        metadataSha256: 'a'.repeat(64),
        mimeType: 'image/png' as const,
        bytes: 8,
        imageSha256: 'b'.repeat(64),
        attribution: 'Example attribution',
        sourcePageUrl: 'https://example.test/work',
        license: { code: 'cc0' },
        licenseReviewRequired: true as const,
        write: { applied: true }
      })),
      readSkillResource: vi.fn(async () => ({
        available: true as const,
        path: 'typst-slides/SKILL.md',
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
    const server = createTylinaMcpServer({
      tools,
      version: 'test',
      coreSkillInstructions: [
        '# Typst Authoring',
        'Prefer reader-visible `[content]` when the API accepts content.'
      ].join('\n')
    })
    const client = new Client({ name: 'test-client', version: 'test' })
    const callCommand = ({ name, arguments: args }: { name: string; arguments: Record<string, unknown> }) =>
      client.callTool({ name: 'tylina', arguments: { command: Object.entries(TYLINA_COMMANDS).find(([, operation]) => operation === name)![0], args } })
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair()

    try {
      await Promise.all([
        server.connect(serverTransport),
        client.connect(clientTransport)
      ])
      expect(client.getInstructions()).toContain(
        'Use your own harness tools'
      )
      expect(client.getInstructions()).toContain('# Typst Authoring')
      expect(client.getInstructions()).toContain('[content]')
      expect(client.getInstructions()).toContain(
        'help only when an operation is unfamiliar'
      )
      expect(client.getInstructions()).toContain(
        'Validate source changes through document.validate'
      )
      expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(['tylina'])
      const publicNames = TYLINA_MCP_TOOL_NAMES.filter(name => !['tylina_tool_runtime', 'tylina_read_skill_resource'].includes(name))
      const listed = { tools: await Promise.all(publicNames.map(async (name) => {
        const command = Object.entries(TYLINA_COMMANDS).find(([, operation]) => operation === name)![0]
        const result = await client.callTool({ name: 'tylina', arguments: { command: 'help', args: { command } } })
        return { ...(result.structuredContent as Record<string, unknown>), name }
      })) as Array<{ name: string; [key: string]: unknown }> }
      expect(listed.tools.map((tool) => tool.name))
        .toEqual(publicNames)
      for (const command of ['file.read', 'file.edit', 'skill.read', 'runtime.prepare']) {
        const result = await client.callTool({ name: 'tylina', arguments: { command } })
        expect(result.isError).toBe(true)
      }
      expect(tools.toolRuntime).not.toHaveBeenCalled()
      expect(listed.tools.find((tool) => tool.name === 'tylina_validate_document'))
        .toMatchObject({
          description: expect.stringContaining('required completion receipt'),
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false
          }
        })
      expect(listed.tools.find((tool) => tool.name === 'tylina_list_templates'))
        .toMatchObject({
          description: expect.stringContaining(
            'authoritative first discovery step'
          )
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
      await expect(callCommand({
        name: 'tylina_list_templates',
        arguments: {
          query: 'paper',
          category: 'paper',
          limit: 5
        }
      })).resolves.toMatchObject({
        structuredContent: {
          available: true,
          source: 'tylina-template-registry',
          matchedCount: 1,
          returnedCount: 1,
          templates: [{
            spec: '@preview/clean-paper:1.0.0',
            name: 'clean-paper'
          }]
        }
      })
      expect(listed.tools.find((tool) => tool.name === 'tylina_set_main_file'))
        .toMatchObject({
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false
          }
        })
      expect(listed.tools.find((tool) => tool.name === 'tylina_export_document'))
        .toMatchObject({
          annotations: {
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
            openWorldHint: false
          }
        })
      await expect(callCommand({
        name: 'tylina_set_main_file',
        arguments: { file: 'slides.typ' }
      })).resolves.toMatchObject({
        structuredContent: {
          valid: true,
          previousMainFile: 'main.typ',
          mainFile: 'slides.typ'
        }
      })
      expect(tools.setMainFile).toHaveBeenCalledWith({ file: 'slides.typ' }, expect.any(AbortSignal))
      await expect(callCommand({
        name: 'tylina_export_document',
        arguments: {
          format: 'pdf',
          destination: 'exports/slides.pdf'
        }
      })).resolves.toMatchObject({
        structuredContent: {
          format: 'pdf',
          mainFile: 'slides.typ',
          paths: ['exports/slides.pdf']
        }
      })
      expect(tools.exportDocument).toHaveBeenCalledWith({
        format: 'pdf',
        destination: 'exports/slides.pdf',
        overwrite: false,
        ppi: 144
      }, expect.any(AbortSignal))
      expect(tools.listTemplates).toHaveBeenCalledWith({
        query: 'paper',
        category: 'paper',
        offset: 0,
        limit: 5
      }, expect.any(AbortSignal))
      const inspectedTemplate = await callCommand({
        name: 'tylina_inspect_template',
        arguments: {
          spec: '@preview/clean-paper:1.0.0',
          include: ['documentation', 'entrypoint', 'thumbnail']
        }
      })
      expect(inspectedTemplate).toMatchObject({
        content: [
          { type: 'text' },
          {
            type: 'image',
            data: 'iVBORw0KGgo=',
            mimeType: 'image/png'
          }
        ],
        structuredContent: {
          available: true,
          template: { spec: '@preview/clean-paper:1.0.0' },
          entrypoint: { content: '= Paper\n' },
          thumbnail: {
            path: 'thumbnail.png',
            sha256: 'thumbnail-sha256'
          }
        }
      })
      expect(inspectedTemplate.structuredContent).not.toHaveProperty(
        'thumbnail.base64'
      )
      expect(tools.inspectTemplate).toHaveBeenCalledWith({
        spec: '@preview/clean-paper:1.0.0',
        include: ['documentation', 'entrypoint', 'thumbnail']
      }, expect.any(AbortSignal))
      expect(listed.tools.find((tool) => tool.name === 'tylina_materialize_template'))
        .toMatchObject({
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true
          }
        })
      await expect(callCommand({
        name: 'tylina_materialize_template',
        arguments: {
          spec: 'tylina:slides/rich/amber-glass@4.0'
        }
      })).resolves.toMatchObject({
        structuredContent: {
          available: true,
          destination: 'themes/amber-glass',
          entrypoint: 'themes/amber-glass/demo.typ',
          relocated: true
        }
      })
      expect(tools.materializeTemplate).toHaveBeenCalledWith({
        spec: 'tylina:slides/rich/amber-glass@4.0'
      }, expect.any(AbortSignal))
      expect(tools.readSkillResource).not.toHaveBeenCalled()
      await expect(callCommand({
        name: 'tylina_validate_document',
        arguments: {}
      })).resolves.toMatchObject({
        structuredContent: {
          valid: true,
          mainFile: 'main.typ'
        }
      })
      expect(tools.validateDocument).toHaveBeenCalledOnce()
      tools.validateDocument.mockResolvedValueOnce({
        valid: false,
        mainFile: 'main.typ',
        diagnostics: [{
          severity: 'error',
          message: 'expected expression'
        }]
      })
      await expect(callCommand({
        name: 'tylina_validate_document',
        arguments: {}
      })).resolves.toMatchObject({
        isError: true,
        structuredContent: {
          valid: false,
          mainFile: 'main.typ',
          diagnostics: [{ message: 'expected expression' }]
        }
      })
      await expect(callCommand({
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
      await expect(callCommand({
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
      }, expect.any(AbortSignal))
      await expect(callCommand({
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
      }, expect.any(AbortSignal))
      await expect(callCommand({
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
      expect(tools.renderPage).toHaveBeenCalledWith({ page: 1, ppi: 144 }, expect.any(AbortSignal))
      await expect(callCommand({
        name: 'tylina_render_page',
        arguments: { page: 1, ppi: 24 }
      })).resolves.toMatchObject({
        structuredContent: { valid: true }
      })
      expect(tools.renderPage).toHaveBeenLastCalledWith({ page: 1, ppi: 24 }, expect.any(AbortSignal))
    } finally {
      await client.close()
      await server.close()
    }
  })
})
