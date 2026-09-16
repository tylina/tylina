// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import type {
  PresentationExportModel,
  RenderedPageMetadata
} from '@tylina/document-intelligence'
import type { ExportApi } from '@tylina/editor-host/export'
import type { SourceEditorLanguageServiceSession } from '../../src/source-editor/language-service/session'
import {
  createExportDocumentIntelligence,
  isQuickPptxEligible,
  useExportController
} from '../../src/export/use-export-controller'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const page = (width: number, height: number): RenderedPageMetadata => ({
  pageIndex: 0,
  pageSize: { width, height },
  pageOffset: { x: 0, y: 0 }
})

const evaluateNull = async () => ({ value: null })

test('quick PPTX eligibility requires real, consistently landscape compiler pages', () => {
  expect(isQuickPptxEligible([])).toBe(false)
  expect(isQuickPptxEligible([page(720, 405)])).toBe(true)
  expect(isQuickPptxEligible([page(405, 720)])).toBe(false)
  expect(isQuickPptxEligible([page(720, 405), page(405, 720)])).toBe(false)
  expect(isQuickPptxEligible([page(405, 405)])).toBe(false)
})

test('publishes compiler-owned quick PPTX availability to the host', async () => {
  const availability = vi.fn()
  const api: ExportApi = {
    resolveWorkspace: async ({ workspace }) => workspace,
    writeResult: vi.fn(async () => ({ paths: [] })),
    chooseDestination: async () => null,
    onQuickPdf: () => () => undefined,
    onShowTool: () => () => undefined,
    setQuickPptxAvailable: availability
  }
  const options = {
    api,
    session: {} as SourceEditorLanguageServiceSession,
    getWorkspace: () => createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': '= Slides' }
    }),
    canExport: true,
    documentIntelligence: {
      compilePresentationModel: vi.fn(),
      evaluateExpression: evaluateNull
    },
    renderedPages: [page(720, 405)]
  }
  function Harness() { useExportController(options); return null }
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(<Harness />))
    expect(availability).toHaveBeenLastCalledWith(true)
  } finally {
    act(() => root.unmount())
    expect(availability).toHaveBeenLastCalledWith(false)
  }
})

test('quick export snapshots synchronous source even before React renders the edit', async () => {
  const create = (text: string) => createWorkspaceState({ rootPath: '/workspace', mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': text } })
  let current = create('Old render')
  let quickPdf!: () => void
  const exportDocument = vi.fn(async () => ({ data: btoa('%PDF-current') }))
  const api: ExportApi = { resolveWorkspace: async ({ workspace }) => workspace,
    writeResult: vi.fn(async () => ({ paths: ['main.pdf'] })), chooseDestination: async () => null,
    onQuickPdf: (handler) => { quickPdf = handler; return () => {} }, onShowTool: () => () => {} }
  const options = { api, session: { exportDocument } as unknown as SourceEditorLanguageServiceSession,
    getWorkspace: () => current, canExport: true }
  function Harness() { useExportController(options); return null }
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(<Harness />))
    current = create('The synchronous edit')
    await act(async () => quickPdf())
    expect(exportDocument).toHaveBeenCalledWith(expect.objectContaining({
      workspace: expect.objectContaining({ files: expect.objectContaining({
        '/workspace/main.typ': expect.objectContaining({ contents: 'The synchronous edit' })
      }) })
    }))
  } finally { act(() => root.unmount()) }
})

test('editable presentation previews and exports share one model per source revision', async () => {
  const first = {
    ...createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': '= First' }
    }),
    sourceRevision: 4
  }
  const second = { ...first, sourceRevision: 5 }
  const model = {
    pages: [{
      pageIndex: 0, width: 720, height: 405,
      fallbackLayers: [],
      elements: [], fallbackTextCount: 0, fallbackShapeCount: 0
    }],
    fonts: [], editableTextCount: 0, editableShapeCount: 0,
    fallbackTextCount: 0, fallbackShapeCount: 0, warnings: []
  }
  const compilePresentationModel = vi.fn(async () => model)
  const compiler = createExportDocumentIntelligence({
    compilePresentationModel,
    evaluateExpression: evaluateNull
  })

  const [left, right] = await Promise.all([
    compiler.compilePresentationModel({ workspace: first }),
    compiler.compilePresentationModel({ workspace: first })
  ])
  expect(left).toBe(model)
  expect(right).toBe(model)
  expect(compilePresentationModel).toHaveBeenCalledTimes(1)

  await compiler.compilePresentationModel({ workspace: second })
  expect(compilePresentationModel).toHaveBeenCalledTimes(2)
})

test('cancelled editable previews stop the compiler request and leave no rejected cache entry', async () => {
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': '= Slides' }
  })
  const compilePresentationModel = vi.fn(() => new Promise<never>(() => undefined))
  const cancelRequest = vi.fn(async () => undefined)
  const compiler = createExportDocumentIntelligence({
    compilePresentationModel,
    evaluateExpression: evaluateNull,
    cancelRequest
  })
  const controller = new AbortController()
  const pending = compiler.compilePresentationModel({ workspace }, controller.signal)

  controller.abort(new DOMException('Changed format', 'AbortError'))

  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(cancelRequest).toHaveBeenCalledWith(expect.stringMatching(/^export-presentation-/u))
  expect(compilePresentationModel).toHaveBeenCalledWith(expect.objectContaining({
    workspace,
    requestId: expect.stringMatching(/^export-presentation-/u)
  }))
})

test('cancelled Eval previews stop their dedicated compiler request', async () => {
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': '= Document' }
  })
  const evaluateExpression = vi.fn(() => new Promise<never>(() => undefined))
  const cancelRequest = vi.fn(async () => undefined)
  const intelligence = createExportDocumentIntelligence({
    compilePresentationModel: vi.fn(),
    evaluateExpression,
    cancelRequest
  })
  const controller = new AbortController()
  const pending = intelligence.evaluateExpression?.({
    workspace,
    expression: 'query(heading)'
  }, controller.signal)

  controller.abort(new DOMException('Expression changed', 'AbortError'))

  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(cancelRequest).toHaveBeenCalledWith(expect.stringMatching(/^export-eval-/u))
  expect(evaluateExpression).toHaveBeenCalledWith(expect.objectContaining({
    workspace,
    expression: 'query(heading)',
    requestId: expect.stringMatching(/^export-eval-/u)
  }))
})

test('one cancelled observer does not stop a presentation model still used by export', async () => {
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': '= Slides' }
  })
  const deferred = createDeferred<PresentationExportModel>()
  const compilePresentationModel = vi.fn(() => deferred.promise)
  const cancelRequest = vi.fn(async () => undefined)
  const compiler = createExportDocumentIntelligence({
    compilePresentationModel,
    evaluateExpression: evaluateNull,
    cancelRequest
  })
  const previewController = new AbortController()
  const preview = compiler.compilePresentationModel({ workspace }, previewController.signal)
  const exported = compiler.compilePresentationModel({ workspace })

  previewController.abort(new DOMException('Changed preview', 'AbortError'))
  await expect(preview).rejects.toMatchObject({ name: 'AbortError' })
  expect(cancelRequest).not.toHaveBeenCalled()

  deferred.resolve({
    pages: [],
    fonts: [],
    editableTextCount: 0,
    editableShapeCount: 0,
    fallbackTextCount: 0,
    fallbackShapeCount: 0,
    warnings: []
  })
  await expect(exported).resolves.toMatchObject({ editableTextCount: 0 })
  expect(compilePresentationModel).toHaveBeenCalledTimes(1)
})

function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((complete) => { resolve = complete })
  return { promise, resolve }
}
