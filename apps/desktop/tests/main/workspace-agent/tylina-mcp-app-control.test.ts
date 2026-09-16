import { mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test, vi } from 'vitest'

import {
  createTylinaMcpAppControlClient,
  createTylinaMcpAppControlServer
} from '../../../src/main/workspace-agent/tylina-mcp-app-control'
import type {
  TylinaMcpRendererControl
} from '../../../src/main/workspace-agent/tylina-mcp-renderer-control'

describe('Tylina MCP app control', () => {
  test('authenticates live main, main switching, and export requests', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-control-'))
    const canonicalRootPath = await realpath(rootPath)
    await writeFile(join(rootPath, 'main.typ'), '= Main\n', 'utf8')
    await writeFile(join(rootPath, 'slides.typ'), '= Slides\n', 'utf8')
    const request = vi.fn<TylinaMcpRendererControl['request']>(async (value) => {
      if (value.kind === 'get-current-main-file') {
        return { kind: 'get-current-main-file', mainFile: 'main.typ' }
      }
      if (value.kind === 'set-main-file') {
        return {
          kind: 'set-main-file',
          previousMainFile: 'main.typ',
          mainFile: 'slides.typ'
        }
      }
      await writeFile(join(rootPath, 'slides.pdf'), 'pdf', 'utf8')
      return {
        kind: 'export-document',
        format: 'pdf',
        paths: ['slides.pdf']
      }
    })
    const materializeTemplate = vi.fn(async ({ spec, destination }: {
      spec: string
      workspaceRootPath: string
      destination?: string
    }) => ({
      available: true as const,
      template: {
        source: 'tylina-slides' as const,
        spec,
        name: 'Amber Glass',
        version: '4.0'
      },
      destination: destination ?? '.',
      entrypoint: destination ? `${destination}/demo.typ` : 'demo.typ',
      relocated: false,
      createdFiles: ['template.typ'],
      unchangedFiles: [],
      avoidedConflicts: []
    }))
    const inspectPackage = vi.fn(async ({ spec }: { spec: string }) => ({
      available: true as const,
      package: {
        spec,
        namespace: 'preview',
        name: 'example',
        version: '1.0.0',
        entrypoint: 'lib.typ',
        authors: [],
        license: 'MIT',
        description: '',
        homepage: null,
        repository: null,
        keywords: [],
        categories: [],
        disciplines: [],
        compiler: '0.15.0',
        updatedAt: null,
        template: null
      },
      source: {
        path: 'lib.typ',
        mediaType: 'text/x-typst' as const,
        bytes: 4,
        content: 'body',
        truncated: false
      }
    }))
    const server = createTylinaMcpAppControlServer({
      rendererControl: { request, dispose: vi.fn() },
      packages: { inspectPackage },
      templates: {
        listTemplates: vi.fn(async () => ({
          available: true as const,
          source: 'tylina-template-registry' as const,
          sourceUrl: 'https://packages.typst.org/preview/index.json' as const,
          catalogCount: 1,
          matchedCount: 1,
          offset: 0,
          limit: 20,
          returnedCount: 1,
          templates: []
        })),
        inspectTemplate: vi.fn(async ({ spec }) => ({
          available: false as const,
          spec,
          error: 'fixture'
        })),
        materializeTemplate
      }
    })

    try {
      const session = await server.createSession({
        rootPath,
        workspaceIdentityPath: '/drafts/control-test'
      })
      const client = createTylinaMcpAppControlClient(session)

      await expect(client.getCurrentMainFile()).resolves.toEqual({
        kind: 'get-current-main-file',
        mainFile: 'main.typ'
      })
      await expect(client.setMainFile({ mainFile: 'slides.typ' }))
        .resolves.toEqual({
          kind: 'set-main-file',
          previousMainFile: 'main.typ',
          mainFile: 'slides.typ'
        })
      await expect(client.exportDocument({
        mainFile: 'slides.typ',
        format: 'pdf',
        destination: 'slides.pdf',
        overwrite: false,
        ppi: 144
      })).resolves.toEqual({
        kind: 'export-document',
        format: 'pdf',
        paths: ['slides.pdf']
      })
      await expect(client.listTemplates({ offset: 0, limit: 20 }))
        .resolves.toMatchObject({
          available: true,
          source: 'tylina-template-registry'
        })
      await expect(client.inspectTemplate({
        spec: '@preview/example:1.0.0',
        include: ['entrypoint']
      })).resolves.toEqual({
        available: false,
        spec: '@preview/example:1.0.0',
        error: 'fixture'
      })
      await expect(client.inspectPackage({
        spec: '@preview/example:1.0.0',
        include: ['source'],
        path: 'lib.typ'
      })).resolves.toMatchObject({
        available: true,
        package: { spec: '@preview/example:1.0.0' },
        source: { path: 'lib.typ', content: 'body' }
      })
      await expect(client.materializeTemplate({
        spec: 'tylina:slides/rich/amber-glass@4.0'
      })).resolves.toMatchObject({
        available: true,
        entrypoint: 'demo.typ',
        createdFiles: ['template.typ']
      })
      expect(request).toHaveBeenNthCalledWith(1, expect.objectContaining({
        kind: 'get-current-main-file',
        workspaceIdentityPath: '/drafts/control-test'
      }), expect.any(AbortSignal))
      expect(request).toHaveBeenNthCalledWith(2, expect.objectContaining({
        kind: 'set-main-file',
        mainFileRelativePath: 'slides.typ'
      }), expect.any(AbortSignal))
      expect(request).toHaveBeenNthCalledWith(3, expect.objectContaining({
        kind: 'export-document',
        destinationPath: join(canonicalRootPath, 'slides.pdf')
      }), expect.any(AbortSignal))
      expect(materializeTemplate).toHaveBeenCalledWith({
        spec: 'tylina:slides/rich/amber-glass@4.0',
        workspaceRootPath: canonicalRootPath
      })
      expect(inspectPackage).toHaveBeenCalledWith({
        spec: '@preview/example:1.0.0',
        include: ['source'],
        path: 'lib.typ'
      }, expect.any(AbortSignal))
    } finally {
      await server.dispose()
    }
  })

  test('rejects invalid authentication, traversal, and existing exports', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-control-safe-'))
    await writeFile(join(rootPath, 'main.typ'), '= Main\n', 'utf8')
    await writeFile(join(rootPath, 'existing.pdf'), 'existing', 'utf8')
    const request = vi.fn<TylinaMcpRendererControl['request']>(async () => ({
      kind: 'get-current-main-file',
      mainFile: 'main.typ'
    }))
    const server = createTylinaMcpAppControlServer({
      rendererControl: { request, dispose: vi.fn() }
    })

    try {
      const session = await server.createSession({
        rootPath,
        workspaceIdentityPath: rootPath
      })
      const unauthorized = createTylinaMcpAppControlClient({
        endpoint: session.endpoint,
        token: 'wrong-token'
      })
      await expect(unauthorized.getCurrentMainFile())
        .rejects.toThrow('Unauthorized')

      const client = createTylinaMcpAppControlClient(session)
      await expect(client.setMainFile({ mainFile: '../outside.typ' }))
        .rejects.toThrow('Invalid control request')
      await expect(client.materializeTemplate({
        spec: 'tylina:slides/rich/amber-glass@4.0',
        destination: '../themes'
      })).rejects.toThrow('Invalid control request')
      await expect(client.inspectPackage({
        spec: '@preview/example:1.0.0',
        include: ['source'],
        path: '../outside.typ'
      })).rejects.toThrow('Invalid control request')
      await expect(client.exportDocument({
        mainFile: 'main.typ',
        format: 'pdf',
        destination: 'existing.pdf',
        overwrite: false,
        ppi: 144
      })).rejects.toThrow('already exists')
      await expect(client.exportDocument({
        mainFile: 'main.typ',
        format: 'pptx-visual',
        destination: 'exports/slides',
        overwrite: false,
        ppi: 144
      })).rejects.toThrow('.pptx')
      expect(request).not.toHaveBeenCalled()
    } finally {
      await server.dispose()
    }
  })

  test('serializes template materialization with later workspace mutations', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-control-queue-'))
    await writeFile(join(rootPath, 'main.typ'), '= Main\n', 'utf8')
    await writeFile(join(rootPath, 'next.typ'), '= Next\n', 'utf8')
    const events: string[] = []
    let releaseMaterialization = (): void => undefined
    let reportMaterializationStarted = (): void => undefined
    const materializationGate = new Promise<void>((resolve) => {
      releaseMaterialization = resolve
    })
    const materializationStarted = new Promise<void>((resolve) => {
      reportMaterializationStarted = resolve
    })
    const request = vi.fn<TylinaMcpRendererControl['request']>(async (value) => {
      if (value.kind === 'get-current-main-file') {
        return { kind: 'get-current-main-file', mainFile: 'main.typ' }
      }
      events.push('set-main')
      return {
        kind: 'set-main-file',
        previousMainFile: 'main.typ',
        mainFile: 'next.typ'
      }
    })
    const server = createTylinaMcpAppControlServer({
      rendererControl: { request, dispose: vi.fn() },
      templates: {
        listTemplates: vi.fn(),
        inspectTemplate: vi.fn(),
        materializeTemplate: vi.fn(async ({ spec }) => {
          events.push('materialize-start')
          reportMaterializationStarted()
          await materializationGate
          events.push('materialize-end')
          return {
            available: true as const,
            template: {
              source: 'tylina-slides' as const,
              spec,
              name: 'Amber Glass',
              version: '4.0'
            },
            destination: '.',
            entrypoint: 'demo.typ',
            relocated: false,
            createdFiles: ['demo.typ'],
            unchangedFiles: [],
            avoidedConflicts: []
          }
        })
      }
    })

    try {
      const client = createTylinaMcpAppControlClient(await server.createSession({
        rootPath,
        workspaceIdentityPath: rootPath
      }))
      const materialize = client.materializeTemplate({
        spec: 'tylina:slides/rich/amber-glass@4.0'
      })
      await materializationStarted
      const setMain = client.setMainFile({ mainFile: 'next.typ' })
      await new Promise<void>((resolve) => setImmediate(resolve))
      expect(events).toEqual(['materialize-start'])

      releaseMaterialization()
      await Promise.all([materialize, setMain])
      expect(events).toEqual(['materialize-start', 'materialize-end', 'set-main'])
    } finally {
      releaseMaterialization()
      await server.dispose()
    }
  })
})
