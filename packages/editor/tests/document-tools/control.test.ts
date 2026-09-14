import { createWorkspaceState } from '@tylina/document-intelligence'
import type { MutableRefObject } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import type { ExportApi } from '@tylina/editor-host/export'
import {
  createTylinaMcpRendererRequestHandler
} from '../../src/document-tools/use-control'
import { executeExport } from '../../src/export/execution'
import type {
  SourceEditorLanguageServiceSession
} from '../../src/source-editor/language-service/session'

vi.mock('../../src/export/execution', () => ({
  executeExport: vi.fn()
}))

describe('shared document tool renderer control', () => {
  beforeEach(() => vi.clearAllMocks())

  test('reads and changes the current main through the workspace transaction', async () => {
    const activeWorkspaceRef = mutableRef({
      rootPath: '/drafts/test',
      mainFilePath: '/drafts/test/main.typ'
    })
    const workspace = createWorkspaceState({
      rootPath: '/drafts/test',
      mainFilePath: '/drafts/test/main.typ',
      files: {
        '/drafts/test/main.typ': '= Main\n',
        '/drafts/test/slides.typ': '= Slides\n'
      }
    })
    const editorStateRef = mutableRef({ workspace })
    const switchMainFile = vi.fn(async (filePath: string) => {
      editorStateRef.current = {
        workspace: createWorkspaceState({
          rootPath: '/drafts/test',
          mainFilePath: filePath,
          files: {
            '/drafts/test/main.typ': '= Main\n',
            '/drafts/test/slides.typ': '= Slides\n'
          }
        })
      }
      return true
    })
    const handler = createTylinaMcpRendererRequestHandler({
      activeWorkspaceRef,
      editorStateRef,
      switchMainFile,
      exportApi: undefined,
      languageServiceSession: null
    })

    await expect(handler({
      kind: 'get-current-main-file',
      requestId: 'get-main',
      workspaceIdentityPath: '/drafts/test'
    })).resolves.toEqual({
      kind: 'get-current-main-file',
      mainFile: 'main.typ'
    })
    await expect(handler({
      kind: 'set-main-file',
      requestId: 'set-main',
      workspaceIdentityPath: '/drafts/test',
      mainFileRelativePath: 'slides.typ'
    })).resolves.toEqual({
      kind: 'set-main-file',
      previousMainFile: 'main.typ',
      mainFile: 'slides.typ'
    })
    expect(switchMainFile).toHaveBeenCalledWith('/drafts/test/slides.typ', undefined)
    expect(activeWorkspaceRef.current.mainFilePath)
      .toBe('/drafts/test/slides.typ')
  })

  test('reads the canonical editor main while the projected workspace prop is stale', async () => {
    const mainFilePath = '/drafts/test/main.typ'
    const slidesFilePath = '/drafts/test/slides.typ'
    const activeWorkspaceRef = mutableRef({
      rootPath: '/drafts/test',
      mainFilePath
    })
    const editorStateRef = mutableRef({
      workspace: createWorkspaceState({
        rootPath: '/drafts/test',
        mainFilePath,
        files: {
          [mainFilePath]: '= Main\n',
          [slidesFilePath]: '= Slides\n'
        }
      })
    })
    const handler = createTylinaMcpRendererRequestHandler({
      activeWorkspaceRef,
      editorStateRef,
      switchMainFile: vi.fn(async () => {
        editorStateRef.current = {
          workspace: createWorkspaceState({
            rootPath: '/drafts/test',
            mainFilePath: slidesFilePath,
            files: {
              [mainFilePath]: '= Main\n',
              [slidesFilePath]: '= Slides\n'
            }
          })
        }
        return true
      }),
      exportApi: undefined,
      languageServiceSession: null
    })

    await handler({
      kind: 'set-main-file',
      requestId: 'set-main',
      workspaceIdentityPath: '/drafts/test',
      mainFileRelativePath: 'slides.typ'
    })
    activeWorkspaceRef.current = {
      rootPath: '/drafts/test',
      mainFilePath
    }

    await expect(handler({
      kind: 'get-current-main-file',
      requestId: 'get-main',
      workspaceIdentityPath: '/drafts/test'
    })).resolves.toEqual({
      kind: 'get-current-main-file',
      mainFile: 'slides.typ'
    })
  })

  test('rejects a main-file switch that reports success without changing canonical state', async () => {
    const mainFilePath = '/drafts/test/main.typ'
    const slidesFilePath = '/drafts/test/slides.typ'
    const workspace = createWorkspaceState({
      rootPath: '/drafts/test',
      mainFilePath,
      files: {
        [mainFilePath]: '= Main\n',
        [slidesFilePath]: '= Slides\n'
      }
    })
    const activeWorkspaceRef = mutableRef({
      rootPath: '/drafts/test',
      mainFilePath
    })
    const handler = createTylinaMcpRendererRequestHandler({
      activeWorkspaceRef,
      editorStateRef: mutableRef({ workspace }),
      switchMainFile: vi.fn(async () => true),
      exportApi: undefined,
      languageServiceSession: null
    })

    await expect(handler({
      kind: 'set-main-file',
      requestId: 'set-main',
      workspaceIdentityPath: '/drafts/test',
      mainFileRelativePath: 'slides.typ'
    })).rejects.toThrow('did not retain')
    expect(activeWorkspaceRef.current.mainFilePath).toBe(mainFilePath)
  })

  test('exports the exact active main through the existing Tinymist pipeline', async () => {
    const mainFilePath = '/workspace/slides.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '= Slides\n' }
    })
    vi.mocked(executeExport).mockResolvedValue({
      paths: ['/workspace/exports/slides.pdf']
    })
    const exportApi = {} as ExportApi
    const languageServiceSession = {} as SourceEditorLanguageServiceSession
    const documentIntelligence = {
      compilePresentationModel: vi.fn()
    }
    const handler = createTylinaMcpRendererRequestHandler({
      activeWorkspaceRef: mutableRef({
        rootPath: '/workspace',
        mainFilePath
      }),
      editorStateRef: mutableRef({ workspace }),
      switchMainFile: vi.fn(async () => true),
      exportApi,
      languageServiceSession,
      documentIntelligence
    })

    await expect(handler({
      kind: 'export-document',
      requestId: 'export',
      workspaceIdentityPath: '/workspace',
      mainFileRelativePath: 'slides.typ',
      format: 'pdf',
      destinationPath: '/workspace/exports/slides.pdf',
      destinationRelativePath: 'exports/slides.pdf',
      overwrite: false,
      ppi: 180
    })).resolves.toEqual({
      kind: 'export-document',
      format: 'pdf',
      paths: ['exports/slides.pdf']
    })
    expect(executeExport).toHaveBeenCalledWith(expect.objectContaining({
      api: expect.objectContaining({ writeResult: expect.any(Function) }),
      session: languageServiceSession,
      workspace,
      settings: expect.objectContaining({ format: 'pdf', ppi: 180 }),
      destination: {
        kind: 'file',
        path: '/workspace/exports/slides.pdf'
      },
      reveal: false
    }))

    vi.mocked(executeExport).mockResolvedValue({
      paths: [
        '/workspace/exports/pages/slides-1.png',
        '/workspace/exports/pages/slides-2.png'
      ]
    })
    await expect(handler({
      kind: 'export-document',
      requestId: 'export-pages',
      workspaceIdentityPath: '/workspace',
      mainFileRelativePath: 'slides.typ',
      format: 'png',
      destinationPath: '/workspace/exports/pages',
      destinationRelativePath: 'exports/pages',
      overwrite: false,
      ppi: 144
    })).resolves.toEqual({
      kind: 'export-document',
      format: 'png',
      paths: [
        'exports/pages/slides-1.png',
        'exports/pages/slides-2.png'
      ]
    })

    vi.mocked(executeExport).mockResolvedValue({
      paths: ['/workspace/exports/slides.pptx']
    })
    await expect(handler({
      kind: 'export-document',
      requestId: 'export-pptx',
      workspaceIdentityPath: '/workspace',
      mainFileRelativePath: 'slides.typ',
      format: 'pptx-editable',
      destinationPath: '/workspace/exports/slides.pptx',
      destinationRelativePath: 'exports/slides.pptx',
      overwrite: false,
      ppi: 144
    })).resolves.toEqual({
      kind: 'export-document',
      format: 'pptx-editable',
      paths: ['exports/slides.pptx']
    })
    expect(executeExport).toHaveBeenLastCalledWith(expect.objectContaining({
      documentIntelligence,
      destination: {
        kind: 'file',
        path: '/workspace/exports/slides.pptx'
      }
    }))
  })

  test('rejects stale workspace and main identities', async () => {
    const mainFilePath = '/workspace/main.typ'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '= Main\n' }
    })
    const handler = createTylinaMcpRendererRequestHandler({
      activeWorkspaceRef: mutableRef({ rootPath: '/workspace', mainFilePath }),
      editorStateRef: mutableRef({ workspace }),
      switchMainFile: vi.fn(async () => true),
      exportApi: {} as ExportApi,
      languageServiceSession: {} as SourceEditorLanguageServiceSession
    })

    await expect(handler({
      kind: 'get-current-main-file',
      requestId: 'wrong-workspace',
      workspaceIdentityPath: '/other'
    })).rejects.toThrow('not active')
    await expect(handler({
      kind: 'export-document',
      requestId: 'wrong-main',
      workspaceIdentityPath: '/workspace',
      mainFileRelativePath: 'slides.typ',
      format: 'pdf',
      destinationPath: '/workspace/slides.pdf',
      destinationRelativePath: 'slides.pdf',
      overwrite: false,
      ppi: 144
    })).rejects.toThrow('no longer active')
    expect(executeExport).not.toHaveBeenCalled()
  })
})

function mutableRef<T>(current: T): MutableRefObject<T> {
  return { current }
}
