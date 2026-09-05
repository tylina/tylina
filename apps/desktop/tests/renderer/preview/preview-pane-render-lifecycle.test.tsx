// @vitest-environment happy-dom

import { act, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { IncrementalSvgFrame } from '@tylina/editor-host/document-intelligence'
import type { EditorCompileQueueRequest } from '../../../../../packages/editor/src/compile/flow'
import type { IncrementalSvgRenderStateResult } from
  '../../../../../packages/editor/src/editor/state'
import { PreviewPane } from '../../../../../packages/editor/src/document/preview-pane'
import { IncrementalSvgRenderInterruptedError } from
  '../../../../../packages/editor/src/document/preview-pane-types'
import type { IncrementalSvgRenderJob, PreviewPaneProps } from
  '../../../../../packages/editor/src/document/preview-pane-types'
import type { SlidesWorkspaceModel } from
  '../../../../../packages/editor/src/document/slides-workspace'
import type { IncrementalSvgDomRenderer } from
  '../../../../../packages/editor/src/preview/incremental-svg-dom-renderer'

const rendererModule = vi.hoisted(() => ({
  create: vi.fn()
}))

vi.mock('../../../../../packages/editor/src/preview/incremental-svg-dom-renderer', () => ({
  createIncrementalSvgDomRenderer: rendererModule.create
}))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const mountedRoots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount()
  })
  rendererModule.create.mockReset()
  delete window.__tylinaIncrementalSvgPerformanceObserver
})

describe('PreviewPane incremental renderer lifecycle', () => {
  test('keeps a keyboard input bridge while the next caret mapping is unavailable', async () => {
    rendererModule.create.mockResolvedValue(createRenderer())
    const container = document.body.appendChild(document.createElement('div'))
    const root = createRoot(container)
    mountedRoots.push(root)
    const pane = createPreviewPane(vi.fn(), vi.fn())
    await act(async () => {
      root.render(<PreviewPane {...pane.props} onInput={vi.fn()} />)
    })
    expect(container.querySelector('[data-testid="document-input-bridge"]')).toBeInstanceOf(HTMLTextAreaElement)
    act(() => { root.unmount(); mountedRoots.splice(mountedRoots.indexOf(root), 1) })
    container.remove()
  })

  test('disposes a renderer that finishes creation after PreviewPane unmounts', async () => {
    let resolveRenderer: ((renderer: IncrementalSvgDomRenderer) => void) | null = null
    const rendererPromise = new Promise<IncrementalSvgDomRenderer>((resolve) => {
      resolveRenderer = resolve
    })
    const renderer = createRenderer()
    rendererModule.create.mockReturnValue(rendererPromise)
    const onResult = vi.fn()
    const onError = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    mountedRoots.push(root)

    await act(async () => {
      root.render(createPreviewPane(onResult, onError))
      await Promise.resolve()
    })
    expect(rendererModule.create).toHaveBeenCalledTimes(1)

    act(() => {
      root.unmount()
      mountedRoots.splice(mountedRoots.indexOf(root), 1)
    })
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0]?.[1]).toBeInstanceOf(
      IncrementalSvgRenderInterruptedError
    )

    await act(async () => {
      resolveRenderer?.(renderer)
      await rendererPromise
      await Promise.resolve()
    })

    expect(renderer.dispose).toHaveBeenCalledTimes(1)
    expect(renderer.applyFrame).not.toHaveBeenCalled()
    expect(onResult).not.toHaveBeenCalled()
  })

  test('releases a failed renderer session while preserving the last DOM', async () => {
    const renderer = createRenderer()
    vi.mocked(renderer.applyFrame).mockRejectedValue(new Error('render failed'))
    rendererModule.create.mockResolvedValue(renderer)
    const onResult = vi.fn()
    const onError = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    mountedRoots.push(root)

    await act(async () => {
      root.render(createPreviewPane(onResult, onError))
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(onError).toHaveBeenCalledOnce()
    expect(renderer.dispose).toHaveBeenCalledWith({
      clearRoot: false
    })
    expect(onResult).not.toHaveBeenCalled()
  })

  test('forwards the opt-in benchmark observer only when the window installs it', async () => {
    const performanceObserver = vi.fn()
    window.__tylinaIncrementalSvgPerformanceObserver = performanceObserver
    const renderer = createRenderer()
    rendererModule.create.mockResolvedValue(renderer)
    const container = document.createElement('div')
    const root = createRoot(container)
    mountedRoots.push(root)

    await act(async () => {
      root.render(createPreviewPane(vi.fn(), vi.fn()))
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(rendererModule.create).toHaveBeenCalledWith(expect.objectContaining({
      performanceObserver
    }))
  })

  test('shares the renderer with a Document-mode filmstrip', async () => {
    const renderer = createRenderer()
    rendererModule.create.mockResolvedValue(renderer)
    const attachRenderer = vi.fn()
    const slidesWorkspace = createSlidesWorkspace(attachRenderer)
    const container = document.createElement('div')
    const root = createRoot(container)
    mountedRoots.push(root)

    await act(async () => {
      root.render(createPreviewPane(vi.fn(), vi.fn(), slidesWorkspace))
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(slidesWorkspace.navigation.enabled).toBe(false)
    expect(attachRenderer).toHaveBeenCalledWith(renderer)
  })

  test('renders a distinct retry even when it has the same provider key', async () => {
    const renderer = createRenderer()
    vi.mocked(renderer.applyFrame).mockResolvedValue({
      sourceRevision: 0,
      frameKind: 'new',
      pageCount: 0,
      pages: [],
      documentSize: { width: 0, height: 0 }
    })
    rendererModule.create.mockResolvedValue(renderer)
    const onResult = vi.fn()
    const onError = vi.fn()
    const container = document.createElement('div')
    const root = createRoot(container)
    mountedRoots.push(root)
    const firstJob = createRenderJob()

    await act(async () => {
      root.render(createPreviewPane(onResult, onError, undefined, firstJob))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(onResult).toHaveBeenCalledOnce()

    const retryJob = createRenderJob()
    await act(async () => {
      root.render(createPreviewPane(onResult, onError, undefined, retryJob))
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(retryJob).not.toBe(firstJob)
    expect(renderer.applyFrame).toHaveBeenCalledTimes(2)
    expect(onResult).toHaveBeenCalledTimes(2)
    expect(onError).not.toHaveBeenCalled()
  })
})

function createRenderer(): IncrementalSvgDomRenderer {
  return {
    applyFrame: vi.fn(),
    renderWindow: vi.fn(),
    renderThumbnailPage: vi.fn(async () => null),
    dispose: vi.fn()
  }
}

function createPreviewPane(
  onResult: (
    request: EditorCompileQueueRequest,
    result: IncrementalSvgRenderStateResult
  ) => void,
  onError: (request: EditorCompileQueueRequest, error: unknown) => void,
  slidesWorkspace?: SlidesWorkspaceModel,
  renderJob: IncrementalSvgRenderJob = createRenderJob()
): ReactElement<PreviewPaneProps> {
  return (
    <PreviewPane
      svgPages={[]}
      slidesModeController={slidesWorkspace?.navigation}
      slidesWorkspace={slidesWorkspace}
      documentWhitespaceHint={null}
      whitespaceHintDisplay={null}
      selectedRenderedPositions={[]}
      selectedRenderedSelectionBoxes={[]}
      sourceLensDraft={null}
      canCommitSourceLensDraft={false}
      canOpenSourceLens={false}
      sourceLensLanguageContext={null}
      isSourceLensLanguageServiceDocumentSynced={false}
      sourceEditorLanguageServiceSession={null}
      sourceEditorDiagnosticMarkers={[]}
      previewKind="loading"
      compileStatus="first-render-pending"
      compileError={null}
      incrementalSvgRenderJob={renderJob}
      onIncrementalSvgRenderResult={onResult}
      onIncrementalSvgRenderError={onError}
    />
  )
}

function createRenderJob(): IncrementalSvgRenderJob {
  return { request: { ...request }, frame: { ...frame } }
}

function createSlidesWorkspace(
  attachRenderer: SlidesWorkspaceModel['thumbnails']['attachRenderer']
): SlidesWorkspaceModel {
  return {
    navigation: {
      enabled: false,
      pages: [],
      currentOrdinal: 0,
      currentPage: null,
      pageCount: 0,
      pageRevealRequest: null,
      applyPageAction: vi.fn(),
      jumpToOrdinal: vi.fn()
    },
    inspection: null,
    stage: 'idle',
    issue: null,
    busy: false,
    constructors: { stage: 'idle', items: [], afterLogicalSlideIndex: undefined },
    thumbnails: {
      lastError: null,
      pages: new Map(),
      rendererAttached: false,
      setDemand: vi.fn(),
      attachRenderer
    }
  }
}

const request: EditorCompileQueueRequest = {
  requestKey: 'workspace:0',
  queueKey: 'workspace:0:base:full',
  sourceRevision: 0,
  baseSourceRevision: null,
  workspace: {
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    rootAccess: 'memory',
    sourceRevision: 0,
    renderGeneration: 0,
    files: {
      '/workspace/main.typ': {
        path: '/workspace/main.typ',
        contents: 'Text'
      }
    },
    resources: {}
  }
}

const framePayload = 'new,frame'
const frame: IncrementalSvgFrame = {
  sourceRevision: 0,
  pageCount: 1,
  frameKind: 'new',
  frameBase64: btoa(framePayload),
  byteLength: framePayload.length
}
