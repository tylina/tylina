// @vitest-environment happy-dom

import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  applyRenderedSvgPages,
  createInitialEditorState,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import type {
  IncrementalSvgDomRenderer,
  IncrementalSvgThumbnailPage,
  IncrementalSvgThumbnailRequest
} from '../../../../../packages/editor/src/preview/incremental-svg-dom-renderer'
import {
  createSlidesThumbnailPixelPerPt,
  slidesThumbnailCacheLimit,
  slidesThumbnailContentDebounceMs,
  slidesThumbnailPixelPerPt,
  slidesThumbnailPpiTiers,
  useSlidesThumbnailPages,
  type SlidesThumbnailDemand,
  type SlidesThumbnailPagesModel
} from '../../../../../packages/editor/src/document/use-slides-thumbnail-pages'
import { createDeferred } from '../test-support/deferred'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
})

describe('Slides thumbnail page cache', () => {
  test('uses a small fixed set of thumbnail PPI tiers', () => {
    expect(slidesThumbnailPpiTiers).toEqual([48, 72, 96, 120])
    expect(createSlidesThumbnailPixelPerPt({
      devicePixelRatio: 2,
      displayWidth: 178,
      pageWidth: 320
    })).toBe(96 / 72)
    expect(createSlidesThumbnailPixelPerPt({
      devicePixelRatio: 2,
      displayWidth: 178,
      pageWidth: 595
    })).toBe(48 / 72)
    expect(createSlidesThumbnailPixelPerPt({
      devicePixelRatio: 4,
      displayWidth: 400,
      pageWidth: 320
    })).toBe(120 / 72)
  })

  test('renders only demanded physical pages at low resolution', async () => {
    vi.useFakeTimers()
    const renderThumbnailPage = vi.fn(createThumbnailPage)
    const harness = createHarness(renderThumbnailPage)
    const state = createRenderedState(10)

    await harness.render(state, Array.from({ length: 10 }, (_, index) => index))
    await flushWork(0)

    expect(renderThumbnailPage).toHaveBeenCalledTimes(10)
    expect(renderThumbnailPage).toHaveBeenNthCalledWith(1, {
      sourceRevision: 0,
      pageIndex: 0,
      pixelPerPt: slidesThumbnailPixelPerPt
    })
    expect(renderThumbnailPage).toHaveBeenNthCalledWith(10, expect.objectContaining({
      pageIndex: 9,
      pixelPerPt: slidesThumbnailPixelPerPt
    }))
    expect(harness.model().pages.size).toBe(10)
  })

  test('bounds demand and retained raster pages for a large deck', async () => {
    vi.useFakeTimers()
    const renderThumbnailPage = vi.fn(createThumbnailPage)
    const harness = createHarness(renderThumbnailPage)
    const pageCount = slidesThumbnailCacheLimit + 8

    await harness.render(
      createRenderedState(pageCount),
      Array.from({ length: pageCount }, (_, index) => index)
    )
    await flushWork(0)

    expect(renderThumbnailPage).toHaveBeenCalledTimes(slidesThumbnailCacheLimit)
    expect(harness.model().pages.size).toBe(slidesThumbnailCacheLimit)
  })

  test('retains old pixels during input and coalesces ordinary successful revisions', async () => {
    vi.useFakeTimers()
    const renderThumbnailPage = vi.fn(createThumbnailPage)
    const harness = createHarness(renderThumbnailPage)
    let state = createRenderedState(2)
    await harness.render(state, [0, 1])
    await flushWork(0)
    expect(harness.model().pages.get(0)?.sourceRevision).toBe(0)
    renderThumbnailPage.mockClear()

    state = createSuccessfulEditState(state, 1)
    await harness.render(state, [0, 1])
    await flushWork(slidesThumbnailContentDebounceMs - 1)
    expect(renderThumbnailPage).not.toHaveBeenCalled()
    expect(harness.model().pages.get(0)?.sourceRevision).toBe(0)

    state = createSuccessfulEditState(state, 2)
    await harness.render(state, [0, 1])
    await flushWork(slidesThumbnailContentDebounceMs - 1)
    expect(renderThumbnailPage).not.toHaveBeenCalled()
    await flushWork(1)
    expect(renderThumbnailPage).toHaveBeenCalledTimes(2)
    expect(harness.model().pages.get(0)?.sourceRevision).toBe(2)
  })

  test('renders a sharper replacement immediately when the visible card grows', async () => {
    vi.useFakeTimers()
    const renderThumbnailPage = vi.fn(createThumbnailPage)
    const harness = createHarness(renderThumbnailPage)
    const state = createRenderedState(1)

    await harness.render(state, [0])
    await flushWork(0)
    renderThumbnailPage.mockClear()
    await harness.render(state, [{ pageIndex: 0, pixelPerPt: 96 / 72 }])
    await flushWork(0)

    expect(renderThumbnailPage).toHaveBeenCalledOnce()
    expect(renderThumbnailPage).toHaveBeenCalledWith(expect.objectContaining({
      pageIndex: 0,
      pixelPerPt: 96 / 72
    }))
    expect(harness.model().pages.get(0)?.pixelWidth).toBe(213)
  })

  test('keeps the highest requested tier while the sidebar is being resized', async () => {
    vi.useFakeTimers()
    const sharperPage = createDeferred<IncrementalSvgThumbnailPage>()
    const renderThumbnailPage = vi.fn(createThumbnailPage)
    const harness = createHarness(renderThumbnailPage)
    const state = createRenderedState(1)

    await harness.render(state, [0])
    await flushWork(0)
    renderThumbnailPage.mockReset()
    renderThumbnailPage.mockImplementationOnce(() => sharperPage.promise)

    await harness.render(state, [{ pageIndex: 0, pixelPerPt: 96 / 72 }])
    await flushWork(0)
    expect(renderThumbnailPage).toHaveBeenCalledOnce()
    await harness.render(state, [{ pageIndex: 0, pixelPerPt: 72 / 72 }])

    await act(async () => {
      sharperPage.resolve(createThumbnailPageValue({
        sourceRevision: 0,
        pageIndex: 0,
        pixelPerPt: 96 / 72
      }))
      await sharperPage.promise
    })
    await harness.render(state, [{ pageIndex: 0, pixelPerPt: 96 / 72 }])
    await flushWork(0)

    expect(renderThumbnailPage).toHaveBeenCalledOnce()
    expect(harness.model().pages.get(0)?.pixelWidth).toBe(213)
  })

  test('tracks successful compile-only previews by render generation', async () => {
    vi.useFakeTimers()
    const renderThumbnailPage = vi.fn(createThumbnailPage)
    const harness = createHarness(renderThumbnailPage)
    let state = createCompileOnlyRenderedState(createRenderedState(1), 'first')

    await harness.render(state, [0])
    await flushWork(0)
    expect(renderThumbnailPage).toHaveBeenLastCalledWith(expect.objectContaining({
      sourceRevision: state.workspace.sourceRevision + 1
    }))
    const firstGeneration = harness.model().pages.get(0)?.renderGeneration
    renderThumbnailPage.mockClear()

    state = createCompileOnlyRenderedState(state, 'second')
    await harness.render(state, [0])
    await flushWork(slidesThumbnailContentDebounceMs)

    expect(renderThumbnailPage).toHaveBeenCalledOnce()
    expect(harness.model().pages.get(0)?.sourceRevision).toBe(
      state.workspace.sourceRevision + 1
    )
    expect(harness.model().pages.get(0)?.renderGeneration).toBeGreaterThan(
      firstGeneration ?? 0
    )
  })

  test('publishes page structure immediately and prioritizes a newly missing page', async () => {
    vi.useFakeTimers()
    const renderThumbnailPage = vi.fn(createThumbnailPage)
    const harness = createHarness(renderThumbnailPage)
    let state = createRenderedState(2)
    await harness.render(state, [0, 1])
    await flushWork(0)
    renderThumbnailPage.mockClear()

    state = createSuccessfulEditState(state, 1, 3)
    await harness.render(state, [0, 1, 2])
    expect(harness.model().pages.has(2)).toBe(false)
    await flushWork(0)

    expect(renderThumbnailPage).toHaveBeenCalledTimes(3)
    expect(harness.model().pages.get(2)?.pageSize).toEqual({ width: 120, height: 120 })
  })

  test('drops stale raster results and prioritizes an explicit same-layout slide action', async () => {
    vi.useFakeTimers()
    const deferred = createDeferred<IncrementalSvgThumbnailPage>()
    const renderThumbnailPage = vi.fn(createThumbnailPage)
    const harness = createHarness(renderThumbnailPage)
    let state = createRenderedState(1)
    await harness.render(state, [0])
    await flushWork(0)
    renderThumbnailPage.mockReset()
    renderThumbnailPage.mockImplementationOnce(() => deferred.promise)
      .mockImplementation(createThumbnailPage)

    state = createSuccessfulEditState(state, 1)
    await harness.render(state, [0], 0)
    await flushWork(0)
    expect(renderThumbnailPage).toHaveBeenCalledOnce()

    state = createSuccessfulEditState(state, 2)
    await harness.render(state, [0], 1)
    await act(async () => {
      deferred.resolve(createThumbnailPageValue({
        sourceRevision: 1,
        pageIndex: 0,
        pixelPerPt: slidesThumbnailPixelPerPt
      }))
      await deferred.promise
    })
    expect(harness.model().pages.get(0)?.sourceRevision).toBe(0)

    await flushWork(0)
    expect(renderThumbnailPage).toHaveBeenCalledTimes(2)
    expect(harness.model().pages.get(0)?.sourceRevision).toBe(2)
  })
})

function createHarness(
  renderThumbnailPage: IncrementalSvgDomRenderer['renderThumbnailPage']
): {
  model(): SlidesThumbnailPagesModel
  render(
    state: EditorState,
    demand: readonly (number | SlidesThumbnailDemand)[],
    structuralRefreshAfterRevision?: number | null
  ): Promise<void>
} {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  let latestModel: SlidesThumbnailPagesModel | null = null
  const renderer = { renderThumbnailPage } as IncrementalSvgDomRenderer
  return {
    model: () => latestModel!,
    async render(state, demand, structuralRefreshAfterRevision = null) {
      await act(async () => {
        root?.render(
          <Harness
            demand={demand}
            onModel={(model) => { latestModel = model }}
            renderer={renderer}
            state={state}
            structuralRefreshAfterRevision={structuralRefreshAfterRevision}
          />
        )
      })
    }
  }
}

function Harness({
  demand,
  onModel,
  renderer,
  state,
  structuralRefreshAfterRevision
}: {
  demand: readonly (number | SlidesThumbnailDemand)[]
  onModel: (model: SlidesThumbnailPagesModel) => void
  renderer: IncrementalSvgDomRenderer
  state: EditorState
  structuralRefreshAfterRevision: number | null
}) {
  const model = useSlidesThumbnailPages({
    enabled: true,
    pageInfos: state.preview.svgPages,
    state,
    structuralRefreshAfterRevision
  })
  onModel(model)
  useEffect(() => model.attachRenderer(renderer), [model.attachRenderer, renderer])
  useEffect(() => model.setDemand(demand.map((request) =>
    typeof request === 'number'
      ? { pageIndex: request, pixelPerPt: slidesThumbnailPixelPerPt }
      : request
  )), [demand, model.setDemand])
  return null
}

async function flushWork(durationMs: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(durationMs)
    await Promise.resolve()
  })
}

async function createThumbnailPage(
  request: IncrementalSvgThumbnailRequest
): Promise<IncrementalSvgThumbnailPage> {
  return createThumbnailPageValue(request)
}

function createThumbnailPageValue(
  request: IncrementalSvgThumbnailRequest
): IncrementalSvgThumbnailPage {
  const pageSize = request.pageIndex === 2
    ? { width: 120, height: 120 }
    : { width: 160, height: 90 }
  return {
    sourceRevision: request.sourceRevision,
    pageIndex: request.pageIndex,
    pageSize,
    pixelWidth: Math.round(pageSize.width * request.pixelPerPt),
    pixelHeight: Math.round(pageSize.height * request.pixelPerPt),
    png: new Blob([`page-${request.pageIndex}-revision-${request.sourceRevision}`], {
      type: 'image/png'
    })
  }
}

function createRenderedState(pageCount: number): EditorState {
  return applyRenderedSvgPages(createInitialEditorState(`pages:${pageCount}`), createPages(pageCount))
}

function createSuccessfulEditState(
  state: EditorState,
  sourceRevision: number,
  pageCount = state.preview.svgPages.length
): EditorState {
  const filePath = state.workspace.mainFilePath
  return applyRenderedSvgPages({
    ...state,
    workspace: {
      ...state.workspace,
      sourceRevision,
      files: {
        ...state.workspace.files,
        [filePath]: {
          ...state.workspace.files[filePath]!,
          contents: `pages:${pageCount}`
        }
      }
    }
  }, createPages(pageCount))
}

function createCompileOnlyRenderedState(state: EditorState, projectedSource: string): EditorState {
  const filePath = state.workspace.mainFilePath
  return applyRenderedSvgPages({
    ...state,
    documentInlineMarkupProjection: {
      kind: 'document-inline-markup-source-projection',
      filePath,
      sourceRevision: state.workspace.sourceRevision,
      markups: [],
      segments: [],
      projectedSource
    }
  }, createPages(state.preview.svgPages.length))
}

function createPages(pageCount: number) {
  return Array.from({ length: pageCount }, (_, pageIndex) => ({
    pageIndex,
    pageSize: pageIndex === 2 ? { width: 120, height: 120 } : { width: 160, height: 90 },
    pageOffset: { x: 0, y: pageIndex * 100 },
    svg: ''
  }))
}
