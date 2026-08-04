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
    const toolRuntime = {
      request: vi.fn(async () => ({
        status: 'ready' as const,
        uvExecutable: '/usr/local/bin/uv',
        uvSource: 'system' as const,
        environment: { UV_CACHE_DIR: '/runtime/cache' }
      })),
      dispose: vi.fn()
    }
    const server = createTylinaMcpAppControlServer({
      rendererControl: { request, dispose: vi.fn() },
      toolRuntime,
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
        }))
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
      await expect(client.toolRuntime()).resolves.toEqual({
        kind: 'tool-runtime',
        status: 'ready',
        uvExecutable: '/usr/local/bin/uv',
        uvSource: 'system',
        environment: { UV_CACHE_DIR: '/runtime/cache' }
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
      expect(request).toHaveBeenNthCalledWith(1, expect.objectContaining({
        kind: 'get-current-main-file',
        workspaceIdentityPath: '/drafts/control-test'
      }))
      expect(request).toHaveBeenNthCalledWith(2, expect.objectContaining({
        kind: 'set-main-file',
        mainFileRelativePath: 'slides.typ'
      }))
      expect(request).toHaveBeenNthCalledWith(3, expect.objectContaining({
        kind: 'export-document',
        destinationPath: join(canonicalRootPath, 'slides.pdf')
      }))
      expect(toolRuntime.request).toHaveBeenCalledWith({ retry: false })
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
      await expect(client.exportDocument({
        mainFile: 'main.typ',
        format: 'pdf',
        destination: 'existing.pdf',
        overwrite: false,
        ppi: 144
      })).rejects.toThrow('already exists')
      expect(request).not.toHaveBeenCalled()
    } finally {
      await server.dispose()
    }
  })
})
