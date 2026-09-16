import { describe, expect, test, vi } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import type { ExportApi } from '@tylina/editor-host/export'
import {
  chooseExportDestination,
  executeExport,
  executeExportPreview,
  normalizeTinymistExportResponse
} from '../../src/export/execution'
import { createDefaultExportSettings } from '../../src/export/model'
import type { SourceEditorLanguageServiceSession } from '../../src/source-editor/language-service/session'

const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

const presenterNotesResponse = (notes: string | null = null) => ({
  path: null,
  data: Buffer.from(JSON.stringify(notes === null ? [] : [{
    value: { pages: [{ idx: 0, note: notes }] }
  }])).toString('base64')
})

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

  test('previews and exports typst eval against the current compiled document', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/main.typ',
      files: { '/project/main.typ': '= One\n\n== Two' }
    })
    const session = { exportDocument: vi.fn() } as unknown as SourceEditorLanguageServiceSession
    const evaluateExpression = vi.fn(async () => ({
      value: [{ level: 1, body: 'One' }, { level: 2, body: 'Two' }],
      warnings: ['A bounded compiler warning']
    }))
    const api = { ...createExportApi(), delivery: 'download' as const }
    const settings = {
      ...createDefaultExportSettings('eval'),
      evalExpression: 'query(heading).map(it => (level: it.level, body: it.body))',
      assetsPath: 'stale-markdown-assets'
    }

    const preview = await executeExportPreview({
      api,
      session,
      workspace,
      settings,
      documentIntelligence: {
        compilePresentationModel: vi.fn(),
        evaluateExpression
      }
    })

    expect(preview).toEqual({
      kind: 'text',
      text: '[\n  {\n    "level": 1,\n    "body": "One"\n  },\n  {\n    "level": 2,\n    "body": "Two"\n  }\n]',
      warnings: ['A bounded compiler warning']
    })
    if (preview.kind !== 'text') throw new Error('Expected an Eval text preview')
    expect(evaluateExpression).toHaveBeenCalledWith(
      { workspace, expression: settings.evalExpression },
      undefined
    )
    expect(session.exportDocument).not.toHaveBeenCalled()

    await executeExport({
      api,
      session,
      workspace,
      settings,
      destination: null,
      reveal: false,
      documentIntelligence: {
        compilePresentationModel: vi.fn(),
        evaluateExpression
      }
    })

    const written = vi.mocked(api.writeResult).mock.calls[0]![0]
    expect(written).toMatchObject({
      format: 'eval',
      extension: 'json',
      response: { path: null, data: null }
    })
    expect(new TextDecoder().decode(written.dataBytes)).toBe(preview.text)
  })

  test('warns before editable PPTX export when a selected page omits an internal link target', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/slides.typ',
      files: { '/project/slides.typ': '= First\n#pagebreak()\n= Second' }
    })
    const session = {
      exportDocument: vi.fn(async () => ({
        total_pages: 1,
        items: [{ page: 0, path: null, data: PNG_1X1 }]
      }))
    } as unknown as SourceEditorLanguageServiceSession
    const page = (pageIndex: number) => ({
      pageIndex,
      width: 720,
      height: 405,
      fallbackLayers: [],
      elements: pageIndex === 0 ? [{
        kind: 'slideLink' as const,
        x: 10,
        y: 10,
        width: 100,
        height: 20,
        pageIndex: 1
      }] : [],
      fallbackTextCount: 0,
      fallbackShapeCount: 0
    })
    const settings = { ...createDefaultExportSettings('pptx-editable'), pages: '1' }

    const preview = await executeExportPreview({
      api: createExportApi(),
      session,
      workspace,
      settings,
      documentIntelligence: {
        compilePresentationModel: vi.fn(async () => ({
          pages: [page(0), page(1)],
          fonts: [],
          editableTextCount: 0,
          editableShapeCount: 0,
          fallbackTextCount: 0,
          fallbackShapeCount: 0,
          warnings: []
        }))
      }
    })

    expect(preview).toMatchObject({
      kind: 'pages',
      presentation: {
        mode: 'editable',
        editableLinkCount: 0,
        warnings: [expect.stringMatching(/Omitted 1 internal link/u)]
      }
    })
  })

  test('writes a real visual PPTX from rendered PNG pages and presenter notes', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/slides.typ',
      files: { '/project/slides.typ': '= Slide' }
    })
    const exportDocument = vi.fn()
      .mockResolvedValueOnce(presenterNotesResponse('Explain this slide.'))
      .mockResolvedValueOnce({
        total_pages: 1,
        items: [{ page: 0, path: null, data: PNG_1X1 }]
      })
    const session = { exportDocument } as unknown as SourceEditorLanguageServiceSession
    const api = createExportApi()
    const settings = { ...createDefaultExportSettings('pptx-visual'), ppi: 1 }

    await executeExport({
      api,
      session,
      workspace,
      settings,
      destination: null,
      reveal: false
    })

    expect(exportDocument).toHaveBeenNthCalledWith(2, expect.objectContaining({
      command: 'tinymist.exportPng',
      options: { fill: '#ffffff', ppi: 1 }
    }))
    const written = vi.mocked(api.writeResult).mock.calls[0]![0]
    expect(written).toMatchObject({ format: 'pptx-visual', extension: 'pptx' })
    expect(written.dataBytes?.slice(0, 2)).toEqual(Uint8Array.from([80, 75]))
  })

  test('writes editable PPTX only from the compiler frame model', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: '/project/slides.typ',
      files: { '/project/slides.typ': '= Editable slide' }
    })
    const exportDocument = vi.fn().mockResolvedValueOnce(presenterNotesResponse())
    const session = { exportDocument } as unknown as SourceEditorLanguageServiceSession
    const compilePresentationModel = vi.fn(async () => ({
      pages: [{
        pageIndex: 0,
        width: 720,
        height: 405,
        fallbackLayers: [],
        elements: [{
          kind: 'text' as const,
          paintOrder: 0,
          x: 72,
          y: 54,
          width: 360,
          height: 30,
          text: 'Editable slide',
          fontFamily: 'Arial',
          fontSize: 20,
          baseline: 76,
          color: '#000000',
          bold: false,
          italic: false,
          rtl: false,
          textBox: null
        }],
        fallbackTextCount: 0,
        fallbackShapeCount: 0
      }],
      fonts: ['Arial'],
      editableTextCount: 1,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    }))
    const api = createExportApi()

    await executeExport({
      api,
      session,
      workspace,
      settings: createDefaultExportSettings('pptx-editable'),
      destination: null,
      reveal: false,
      documentIntelligence: { compilePresentationModel }
    })

    expect(compilePresentationModel).toHaveBeenCalledWith({ workspace }, expect.anything())
    expect(exportDocument).toHaveBeenCalledTimes(1)
    expect(exportDocument).toHaveBeenCalledWith(expect.objectContaining({
      command: 'tinymist.exportQuery'
    }))
    const written = vi.mocked(api.writeResult).mock.calls[0]![0]
    expect(written).toMatchObject({ format: 'pptx-editable', extension: 'pptx' })
    expect(written.dataBytes?.slice(0, 2)).toEqual(Uint8Array.from([80, 75]))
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
