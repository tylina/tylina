import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'

import type {
  DocumentIntelligenceService
} from '../../../src/main/document-intelligence/service'
import {
  createTylinaMcpToolService
} from '../../../src/main/workspace-agent/tylina-mcp-tools'

describe('Tylina MCP tools', () => {
  test('returns one reusable tool runtime bound to the active workspace', async () => {
    const toolRuntime = vi.fn(async () => ({
      kind: 'tool-runtime' as const,
      status: 'ready' as const,
      uvExecutable: '/usr/local/bin/uv',
      uvSource: 'system' as const,
      environment: { UV_CACHE_DIR: '/runtime/cache' }
    }))
    const service = createTylinaMcpToolService({
      rootPath: '/workspace',
      mainFilePath: null,
      skillsRootPath: '/skills',
      intelligence: {} as DocumentIntelligenceService,
      appControl: {
        getCurrentMainFile: vi.fn(),
        setMainFile: vi.fn(),
        exportDocument: vi.fn(),
        toolRuntime
      }
    })

    await expect(service.toolRuntime()).resolves.toEqual({
      workspaceRoot: '/workspace',
      skillsRoot: '/skills',
      status: 'ready',
      uvExecutable: '/usr/local/bin/uv',
      uvSource: 'system',
      environment: { UV_CACHE_DIR: '/runtime/cache' }
    })
    expect(toolRuntime).toHaveBeenCalledWith({ retry: false }, undefined)
  })

  test('uses an injected registry loader without reading the workspace', async () => {
    const loadTemplateCatalog = vi.fn(async () => [{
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
    }])
    const service = createTylinaMcpToolService({
      rootPath: '/workspace-that-does-not-exist',
      mainFilePath: null,
      intelligence: {} as DocumentIntelligenceService,
      loadTemplateCatalog
    })

    await expect(service.listTemplates({
      query: 'clean',
      offset: 0,
      limit: 20
    })).resolves.toMatchObject({
      available: true,
      catalogCount: 1,
      matchedCount: 1,
      templates: [{
        spec: '@preview/clean-paper:1.0.0'
      }]
    })
    await service.listTemplates({
      offset: 0,
      limit: 20
    })
    expect(loadTemplateCatalog).toHaveBeenCalledTimes(2)
  })

  test('materializes an exact inspected template through workspace-bound app control', async () => {
    const materializeTemplate = vi.fn(async () => ({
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
      createdFiles: ['themes/amber-glass/template.typ'],
      unchangedFiles: [],
      avoidedConflicts: ['demo.typ']
    }))
    const service = createTylinaMcpToolService({
      rootPath: '/workspace',
      mainFilePath: null,
      intelligence: {} as DocumentIntelligenceService,
      appControl: {
        getCurrentMainFile: vi.fn(),
        setMainFile: vi.fn(),
        exportDocument: vi.fn(),
        toolRuntime: vi.fn(),
        materializeTemplate
      }
    })

    const signal = new AbortController().signal
    await expect(service.materializeTemplate({
      spec: 'tylina:slides/rich/amber-glass@4.0'
    }, signal)).resolves.toMatchObject({
      available: true,
      entrypoint: 'themes/amber-glass/demo.typ'
    })
    expect(materializeTemplate).toHaveBeenCalledWith({
      spec: 'tylina:slides/rich/amber-glass@4.0'
    }, signal)
  })

  test('reads the live Tylina main file instead of the launch snapshot', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-live-main-'))
    const launchMainFilePath = join(rootPath, 'main.typ')
    const currentMainFilePath = join(rootPath, 'slides.typ')
    await writeFile(launchMainFilePath, '= Old main\n', 'utf8')
    await writeFile(currentMainFilePath, '= Current main\n', 'utf8')
    const validateWorkspace = vi.fn(async (): Promise<{
      valid: boolean
      diagnostics?: Array<{ severity: 'error'; message: string }>
    }> => ({ valid: true }))
    const appControl = {
      getCurrentMainFile: vi.fn(async () => ({
        kind: 'get-current-main-file' as const,
        mainFile: 'slides.typ'
      })),
      setMainFile: vi.fn(),
      exportDocument: vi.fn(),
      toolRuntime: vi.fn()
    }
    const service = createTylinaMcpToolService({
      rootPath,
      mainFilePath: launchMainFilePath,
      intelligence: {
        validateWorkspace
      } as unknown as DocumentIntelligenceService,
      appControl
    })

    await expect(service.workspaceInfo()).resolves.toMatchObject({
      mainFile: 'slides.typ',
      mainFileAvailable: true
    })
    await expect(service.validateDocument()).resolves.toMatchObject({
      valid: true,
      mainFile: 'slides.typ'
    })
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        mainFilePath: currentMainFilePath,
        files: {
          [currentMainFilePath]: {
            path: currentMainFilePath,
            contents: '= Current main\n'
          }
        }
      })
    }, undefined)
    expect(appControl.getCurrentMainFile).toHaveBeenCalledTimes(2)
  })

  test('validates before changing the live Tylina main file', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-set-main-'))
    const mainFilePath = join(rootPath, 'main.typ')
    const slidesFilePath = join(rootPath, 'slides.typ')
    await writeFile(mainFilePath, '= Main\n', 'utf8')
    await writeFile(slidesFilePath, '= Slides\n', 'utf8')
    const validateWorkspace = vi.fn(async (): Promise<{
      valid: boolean
      diagnostics?: Array<{ severity: 'error'; message: string }>
    }> => ({ valid: true }))
    const setMainFile = vi.fn(async () => ({
      kind: 'set-main-file' as const,
      previousMainFile: 'main.typ',
      mainFile: 'slides.typ'
    }))
    const service = createTylinaMcpToolService({
      rootPath,
      mainFilePath,
      intelligence: {
        validateWorkspace
      } as unknown as DocumentIntelligenceService,
      appControl: {
        getCurrentMainFile: vi.fn(async () => ({
          kind: 'get-current-main-file' as const,
          mainFile: 'main.typ'
        })),
        setMainFile,
        exportDocument: vi.fn(),
        toolRuntime: vi.fn()
      }
    })

    await expect(service.setMainFile({ file: 'slides.typ' })).resolves.toEqual({
      valid: true,
      previousMainFile: 'main.typ',
      mainFile: 'slides.typ'
    })
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({ mainFilePath: slidesFilePath })
    }, undefined)
    expect(setMainFile).toHaveBeenCalledWith({ mainFile: 'slides.typ' }, undefined)

    validateWorkspace.mockResolvedValueOnce({
      valid: false,
      diagnostics: [{ severity: 'error', message: 'broken candidate' }]
    })
    await expect(service.setMainFile({ file: 'main.typ' }))
      .rejects.toThrow('broken candidate')
    expect(setMainFile).toHaveBeenCalledOnce()
  })

  test('exports the live current main through Tylina app control', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-export-'))
    const mainFilePath = join(rootPath, 'slides.typ')
    await writeFile(mainFilePath, '= Slides\n', 'utf8')
    const exportDocument = vi.fn(async () => ({
      kind: 'export-document' as const,
      format: 'pdf' as const,
      paths: ['exports/slides.pdf']
    }))
    const service = createTylinaMcpToolService({
      rootPath,
      mainFilePath: null,
      intelligence: {} as DocumentIntelligenceService,
      appControl: {
        getCurrentMainFile: vi.fn(async () => ({
          kind: 'get-current-main-file' as const,
          mainFile: 'slides.typ'
        })),
        setMainFile: vi.fn(),
        exportDocument,
        toolRuntime: vi.fn()
      }
    })

    await expect(service.exportDocument({
      format: 'pdf',
      destination: 'exports/slides.pdf',
      overwrite: false,
      ppi: 144
    })).resolves.toEqual({
      format: 'pdf',
      mainFile: 'slides.typ',
      paths: ['exports/slides.pdf']
    })
    expect(exportDocument).toHaveBeenCalledWith({
      mainFile: 'slides.typ',
      format: 'pdf',
      destination: 'exports/slides.pdf',
      overwrite: false,
      ppi: 144
    }, undefined)
  })

  test('reads bounded semantic targets from a requested workspace source', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-targets-'))
    const mainFilePath = join(rootPath, 'main.typ')
    const chapterPath = join(rootPath, 'chapters', 'method.typ')
    await mkdir(join(rootPath, 'chapters'))
    await writeFile(mainFilePath, '#include "chapters/method.typ"\n', 'utf8')
    await writeFile(chapterPath, '= Method\n', 'utf8')
    const documentNodes = vi.fn(async () => [
      {
        id: 'paragraph',
        sourceRevision: 0,
        moveScope: 'root',
        kind: 'paragraph' as const,
        preview: 'Excluded paragraph',
        range: {
          filePath: chapterPath,
          start: { offset: 0, line: 0, column: 0 },
          end: { offset: 1, line: 0, column: 1 }
        },
        movable: true,
        duplicable: true,
        insertableBelow: true,
        children: []
      },
      ...Array.from({ length: 257 }, (_, index) => ({
        id: `figure-${index}`,
        sourceRevision: 0,
        moveScope: 'root',
        kind: 'figure' as const,
        preview: `#figure([Figure ${index}])`,
        range: {
          filePath: chapterPath,
          start: { offset: index, line: index, column: 0 },
          end: { offset: index + 1, line: index, column: 1 }
        },
        movable: true,
        duplicable: true,
        insertableBelow: true,
        children: []
      }))
    ])
    const service = createTylinaMcpToolService({
      rootPath,
      mainFilePath,
      intelligence: {
        documentNodes
      } as unknown as DocumentIntelligenceService
    })

    const result = await service.semanticTargets({
      file: 'chapters/method.typ',
      kinds: ['figure']
    })

    expect(result).toMatchObject({
      valid: true,
      mainFile: 'main.typ',
      sourceFile: 'chapters/method.typ',
      scope: 'source-file',
      targetCount: 257,
      targetsTruncated: true
    })
    if (!result.valid) throw new Error(result.error)
    expect(result.targets).toHaveLength(256)
    expect(result.targets[0]).toEqual({
      kind: 'figure',
      preview: '#figure([Figure 0])',
      location: {
        file: 'chapters/method.typ',
        start: { line: 1, column: 1 },
        end: { line: 1, column: 2 }
      }
    })
    expect(documentNodes).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: {
          [mainFilePath]: {
            path: mainFilePath,
            contents: '#include "chapters/method.typ"\n'
          },
          [chapterPath]: {
            path: chapterPath,
            contents: '= Method\n'
          }
        }
      }),
      filePath: chapterPath
    }, undefined)
    await expect(service.semanticTargets({
      file: '../outside.typ',
      kinds: ['figure']
    })).resolves.toMatchObject({
      valid: false,
      mainFile: 'main.typ',
      error: 'Tylina MCP path must be a canonical workspace-relative path'
    })
    expect(documentNodes).toHaveBeenCalledOnce()
  })

  test('builds a bounded outline from provider-derived heading metadata', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-outline-'))
    const mainFilePath = join(rootPath, 'main.typ')
    await writeFile(mainFilePath, '= Source title\n', 'utf8')
    const documentNodes = vi.fn(async () => Array.from(
      { length: 257 },
      (_, index) => ({
        id: `heading-${index}`,
        sourceRevision: 0,
        moveScope: 'root',
        kind: 'heading' as const,
        preview: '= This preview must not become the title',
        heading: {
          level: index === 0 ? 1 : 2,
          title: index === 0 ? 'Provider title' : `Section ${index}`
        },
        range: {
          filePath: mainFilePath,
          start: { offset: index, line: index, column: 0 },
          end: { offset: index + 1, line: index, column: 1 }
        },
        movable: true,
        duplicable: true,
        insertableBelow: true,
        children: []
      })
    ))
    const service = createTylinaMcpToolService({
      rootPath,
      mainFilePath,
      intelligence: {
        documentNodes
      } as unknown as DocumentIntelligenceService
    })

    const result = await service.documentOutline()

    expect(result).toMatchObject({
      valid: true,
      mainFile: 'main.typ',
      scope: 'main-file',
      headingCount: 257,
      headingsTruncated: true
    })
    if (!result.valid) throw new Error(result.error)
    expect(result.headings).toHaveLength(256)
    expect(result.headings[0]).toEqual({
      level: 1,
      title: 'Provider title',
      location: {
        file: 'main.typ',
        start: { line: 1, column: 1 },
        end: { line: 1, column: 2 }
      }
    })
    expect(documentNodes).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: {
          [mainFilePath]: {
            path: mainFilePath,
            contents: '= Source title\n'
          }
        }
      }),
      filePath: mainFilePath
    }, undefined)
  })

  test('builds page summaries without requesting rendered SVG payloads', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-summary-'))
    const mainFilePath = join(rootPath, 'main.typ')
    await writeFile(mainFilePath, '= Summary\n', 'utf8')
    const renderPageSummary = vi.fn(async () => ({
      pages: [{
        pageIndex: 0,
        pageSize: { width: 595, height: 842 }
      }]
    }))
    const compileToSvgPages = vi.fn(async () => [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg><text>unnecessary payload</text></svg>'
    }])
    const service = createTylinaMcpToolService({
      rootPath,
      mainFilePath,
      intelligence: {
        renderPageSummary,
        compileToSvgPages
      } as unknown as DocumentIntelligenceService
    })

    await expect(service.renderSummary()).resolves.toEqual({
      valid: true,
      mainFile: 'main.typ',
      pageCount: 1,
      pages: [{
        page: 1,
        width: 595,
        height: 842
      }]
    })
    expect(renderPageSummary).toHaveBeenCalledOnce()
    expect(compileToSvgPages).not.toHaveBeenCalled()
  })

  test('reads the current filesystem revision through the provider boundary', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-tools-'))
    const mainFilePath = join(rootPath, 'paper.typ')
    const chapterPath = join(rootPath, 'chapters', 'intro.typ')
    const imagePath = join(rootPath, 'figure.svg')
    await mkdir(join(rootPath, 'chapters'))
    await writeFile(mainFilePath, '= First\n', 'utf8')
    await writeFile(chapterPath, 'Intro', 'utf8')
    await writeFile(imagePath, '<svg/>', 'utf8')

    const validateWorkspace = vi.fn(async () => ({
      valid: true,
      diagnosticCount: 1,
      diagnostics: [{
        severity: 'warning' as const,
        message: 'unused label',
        hints: ['remove it'],
        range: {
          filePath: chapterPath,
          start: { offset: 0, line: 0, column: 0 },
          end: { offset: 5, line: 0, column: 5 }
        }
      }]
    }))
    const renderPageSummary = vi.fn(async (
      _request: Parameters<DocumentIntelligenceService['renderPageSummary']>[0]
    ) => ({
      pages: [{
        pageIndex: 0,
        pageSize: { width: 595, height: 842 }
      }]
    }))
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const renderPngPage = vi.fn(async (
      _request: Parameters<DocumentIntelligenceService['renderPngPage']>[0]
    ) => ({
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      pixelWidth: 1190,
      pixelHeight: 1684,
      ppi: 144,
      pngBase64: pngBytes.toString('base64')
    }))
    const renderPngOverview = vi.fn(async (
      _request: Parameters<DocumentIntelligenceService['renderPngOverview']>[0]
    ) => ({
      totalPageCount: 1,
      pages: [{
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        pixelWidth: 397,
        pixelHeight: 561,
        ppi: 48,
        pngBase64: pngBytes.toString('base64')
      }]
    }))
    const dispose = vi.fn()
    const intelligence = {
      validateWorkspace,
      renderPageSummary,
      renderPngPage,
      renderPngOverview,
      dispose
    } as unknown as DocumentIntelligenceService
    const service = createTylinaMcpToolService({
      rootPath,
      mainFilePath,
      intelligence
    })

    await expect(service.workspaceInfo()).resolves.toMatchObject({
      mainFile: 'paper.typ',
      sourceFileCount: 1,
      fileCountsScope: 'known',
      resourceFileCount: 0 // Standalone inspection does not enumerate unrelated root resources.
    })
    await expect(service.validateDocument()).resolves.toEqual({
      valid: true,
      mainFile: 'paper.typ',
      diagnosticCount: 1,
      diagnostics: [{
        severity: 'warning',
        message: 'unused label',
        hints: ['remove it'],
        location: {
          file: 'chapters/intro.typ',
          start: { line: 1, column: 1 },
          end: { line: 1, column: 6 }
        }
      }]
    })
    expect(validateWorkspace).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        rootPath,
        mainFilePath,
        rootAccess: 'filesystem',
        files: {
          [mainFilePath]: {
            path: mainFilePath,
            contents: '= First\n'
          }
        }
      })
    }, undefined)

    expect(validateWorkspace).not.toHaveBeenCalledWith({ workspace: expect.objectContaining({ filePaths: expect.anything() }) }, undefined)
    await writeFile(mainFilePath, '= Second\n', 'utf8')
    await expect(service.renderSummary()).resolves.toEqual({
      valid: true,
      mainFile: 'paper.typ',
      pageCount: 1,
      pages: [{
        page: 1,
        width: 595,
        height: 842
      }]
    })
    expect(renderPageSummary).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        files: {
          [mainFilePath]: {
            path: mainFilePath,
            contents: '= Second\n'
          }
        }
      })
    }, undefined)
    await expect(service.renderPage({ page: 1, ppi: 144 })).resolves.toEqual({
      valid: true,
      mainFile: 'paper.typ',
      mainFileSha256: createHash('sha256').update('= Second\n').digest('hex'),
      page: 1,
      ppi: 144,
      pageSizePoints: { width: 595, height: 842 },
      imageSizePixels: { width: 1190, height: 1684 },
      mimeType: 'image/png',
      imageSha256: createHash('sha256').update(pngBytes).digest('hex'),
      pngBase64: pngBytes.toString('base64')
    })
    expect(renderPngPage).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        diskRevision: expect.any(String),
        files: {
          [mainFilePath]: {
            path: mainFilePath,
            contents: '= Second\n'
          }
        }
      }),
      pageIndex: 0,
      ppi: 144
    }, undefined)
    await expect(service.renderOverview({
      startPage: 1,
      pageCount: 6,
      ppi: 48
    })).resolves.toEqual({
      valid: true,
      mainFile: 'paper.typ',
      mainFileSha256: createHash('sha256').update('= Second\n').digest('hex'),
      totalPageCount: 1,
      startPage: 1,
      requestedPageCount: 6,
      returnedPageCount: 1,
      ppi: 48,
      pages: [{
        page: 1,
        pageSizePoints: { width: 595, height: 842 },
        imageSizePixels: { width: 397, height: 561 },
        mimeType: 'image/png',
        imageSha256: createHash('sha256').update(pngBytes).digest('hex'),
        pngBase64: pngBytes.toString('base64')
      }]
    })
    expect(renderPngOverview).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        diskRevision: expect.any(String),
        files: {
          [mainFilePath]: {
            path: mainFilePath,
            contents: '= Second\n'
          }
        }
      }),
      startPageIndex: 0,
      pageCount: 6,
      ppi: 48
    }, undefined)
    const summaryDiskRevision =
      renderPageSummary.mock.calls.at(0)?.[0].workspace.diskRevision
    const imageDiskRevision =
      renderPngPage.mock.calls.at(0)?.[0].workspace.diskRevision
    expect(summaryDiskRevision).not.toBe(imageDiskRevision)

    service.dispose()
    expect(dispose).toHaveBeenCalledOnce()
  })

  test('reports a missing main file without guessing one', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-no-main-'))
    await writeFile(join(rootPath, 'other.typ'), '= Other\n', 'utf8')
    const intelligence = {
      validateWorkspace: vi.fn(),
      renderPageSummary: vi.fn(),
      renderPngOverview: vi.fn(),
      renderPngPage: vi.fn()
    } as unknown as DocumentIntelligenceService
    const service = createTylinaMcpToolService({
      rootPath,
      mainFilePath: null,
      intelligence
    })

    await expect(service.workspaceInfo()).resolves.toMatchObject({
      mainFile: null,
      sourceFileCount: 0 // No file is known until a caller selects or reads it.
    })
    await expect(service.validateDocument()).resolves.toEqual({
      valid: false,
      mainFile: null,
      error: 'This workspace does not have a main Typst file.'
    })
    expect(intelligence.validateWorkspace).not.toHaveBeenCalled()
    await expect(service.renderOverview({
      startPage: 1,
      pageCount: 6,
      ppi: 48
    })).resolves.toEqual({
      valid: false,
      mainFile: null,
      error: 'This workspace does not have a main Typst file.'
    })
    expect(intelligence.renderPngOverview).not.toHaveBeenCalled()
    await expect(service.renderPage({ page: 1, ppi: 144 })).resolves.toEqual({
      valid: false,
      mainFile: null,
      error: 'This workspace does not have a main Typst file.'
    })
    expect(intelligence.renderPngPage).not.toHaveBeenCalled()
  })

  test('bounds diagnostics while reporting the provider total', async () => {
    const rootPath = await mkdtemp(join(tmpdir(), 'tylina-mcp-diagnostics-'))
    const mainFilePath = join(rootPath, 'main.typ')
    await writeFile(mainFilePath, '#missing-function()', 'utf8')
    const diagnostics = Array.from({ length: 101 }, (_, index) => ({
      severity: 'error' as const,
      message: index === 0 ? 'x'.repeat(5_000) : `error ${index}`,
      hints: Array.from({ length: 9 }, () => 'hint'),
      range: {
        filePath: mainFilePath,
        start: { offset: 1, line: 0, column: 1 },
        end: { offset: 17, line: 0, column: 17 }
      }
    }))
    const intelligence = {
      validateWorkspace: vi.fn(async () => ({
        valid: false,
        diagnosticCount: diagnostics.length,
        diagnostics
      }))
    } as unknown as DocumentIntelligenceService
    const service = createTylinaMcpToolService({
      rootPath,
      mainFilePath,
      intelligence
    })

    const result = await service.validateDocument()
    expect(result.diagnosticCount).toBe(101)
    expect(result.diagnosticsTruncated).toBe(true)
    expect(result.diagnostics).toHaveLength(100)
    expect(result.diagnostics?.[0].message.length).toBeLessThanOrEqual(4_096)
    expect(result.diagnostics?.[0].hints).toHaveLength(8)
  })
})
