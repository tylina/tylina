import { describe, expect, test, vi } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import type { ExportApi } from '@tylina/editor-host/export'
import {
  chooseExportDestination,
  executeExport,
  executeExportPreview,
  normalizeTinymistExportResponse
} from '../../../../../packages/editor/src/export/execution'
import { createDefaultExportSettings } from '../../../../../packages/editor/src/export/model'
import type { SourceEditorLanguageServiceSession } from '../../../../../packages/editor/src/source-editor/language-service/session'

describe('export execution', () => {
  test('cancellation during compiler work prevents the delayed export from being written', async () => {
    const workspace = createWorkspaceState({ rootPath: '/project', mainFilePath: '/project/main.typ', files: { '/project/main.typ': '= Main' } })
    const abort = new AbortController(), api = createExportApi()
    const session = { exportDocument: vi.fn(async () => {
      abort.abort(new Error('Cancelled'))
      return { path: null, data: Buffer.from('%PDF').toString('base64') }
    }) } as unknown as SourceEditorLanguageServiceSession
    await expect(executeExport({ api, session, workspace, settings: createDefaultExportSettings('pdf'),
      destination: null, reveal: false, signal: abort.signal })).rejects.toThrow('Cancelled')
    expect(api.writeResult).not.toHaveBeenCalled()
  })
  test('exports canonical workspace source and delegates only file writing to main', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': '= Current source\n' }
    })
    const response = {
      path: null,
      data: Buffer.from('%PDF').toString('base64')
    }
    const session = {
      exportDocument: vi.fn(async () => response)
    } as unknown as SourceEditorLanguageServiceSession
    const api = createExportApi()

    const result = await executeExport({
      api,
      session,
      workspace,
      settings: createDefaultExportSettings('pdf'),
      destination: null,
      reveal: true
    })

    expect(session.exportDocument).toHaveBeenCalledWith({
      workspace: expect.objectContaining({ rootPath: '/project' }),
      command: 'tinymist.exportPdf',
      options: {}
    })
    expect(api.writeResult).toHaveBeenCalledWith({
      workspaceRootPath: '/project',
      mainFilePath: '/project/main.typ',
      format: 'pdf',
      extension: 'pdf',
      response,
      destination: null,
      pageNumberTemplate: undefined,
      reveal: true
    })
    expect(result.paths).toEqual(['/project/main.pdf'])
  })

  test('chooses a directory for unmerged page exports', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/deck.typ',
      files: { '/project/deck.typ': '#pagebreak()\n' }
    })
    const api = createExportApi()

    await chooseExportDestination({
      api,
      workspace,
      settings: createDefaultExportSettings('svg')
    })

    expect(api.chooseDestination).toHaveBeenCalledWith({
      workspaceRootPath: '/project',
      mainFilePath: '/project/deck.typ',
      format: 'svg',
      extension: 'svg',
      multiple: true
    })
  })

  test('normalizes Tinymist paged responses that use the Rust field name', () => {
    expect(
      normalizeTinymistExportResponse({
        total_pages: 2,
        items: [{ page: 0, path: '/tmp/page-1.png', data: 'AA==' }]
      })
    ).toEqual({
      totalPages: 2,
      items: [{ page: 0, path: '/tmp/page-1.png', data: 'AA==' }]
    })
  })

  test('creates page preview data without writing an export file', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': '= Preview' }
    })
    const session = {
      exportDocument: vi.fn(async () => ({
        total_pages: 1,
        items: [{ page: 0, path: null, data: 'PHN2Zz48L3N2Zz4=' }]
      }))
    } as unknown as SourceEditorLanguageServiceSession
    const api = createExportApi()

    const preview = await executeExportPreview({
      api,
      session,
      workspace,
      settings: createDefaultExportSettings('svg')
    })

    expect(preview).toEqual({
      kind: 'pages',
      pages: [
        {
          pageNumber: 1,
          imageData: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='
        }
      ]
    })
    expect(api.writeResult).not.toHaveBeenCalled()
  })
})

function createExportApi(): ExportApi {
  return {
    resolveWorkspace: vi.fn(async ({ workspace }) => workspace),
    chooseDestination: vi.fn(async () => ({ kind: 'directory' as const, path: '/exports' })),
    writeResult: vi.fn(async () => ({ paths: ['/project/main.pdf'] })),
    onQuickPdf: vi.fn(() => () => undefined),
    onShowTool: vi.fn(() => () => undefined)
  }
}
