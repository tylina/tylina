import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type {
  IncrementalSvgDomRenderer,
  IncrementalSvgThumbnailPage
} from '../preview/incremental-svg-dom-renderer'
import { createEditorCompileWorkspace, type EditorState } from '../editor/state'

export const slidesThumbnailMinimumPpi = 48
export const slidesThumbnailMaximumPpi = 120
export const slidesThumbnailPpiTiers = [
  slidesThumbnailMinimumPpi,
  72,
  96,
  slidesThumbnailMaximumPpi
] as const
export const slidesThumbnailPixelPerPt = slidesThumbnailMinimumPpi / 72
export const slidesThumbnailContentDebounceMs = 450
export const slidesThumbnailCacheLimit = 24
const slidesThumbnailResolutionOverscan = 1.1

export interface SlidesThumbnailDemand {
  pageIndex: number
  pixelPerPt: number
}

export interface SlidesThumbnailPage extends IncrementalSvgThumbnailPage {
  renderGeneration: number
}

interface SlidesThumbnailPageInfo {
  pageIndex: number
  pageSize: {
    width: number
    height: number
  }
}

export interface SlidesThumbnailPagesModel {
  lastError: string | null
  pages: ReadonlyMap<number, SlidesThumbnailPage>
  rendererAttached: boolean
  setDemand(demand: readonly SlidesThumbnailDemand[]): void
  attachRenderer(renderer: IncrementalSvgDomRenderer | null): void
}

export function useSlidesThumbnailPages({
  enabled,
  pageInfos,
  state,
  structuralRefreshAfterRevision
}: {
  enabled: boolean
  pageInfos: readonly SlidesThumbnailPageInfo[]
  state: EditorState
  structuralRefreshAfterRevision: number | null
}): SlidesThumbnailPagesModel {
  const [pages, setPages] = useState<ReadonlyMap<number, SlidesThumbnailPage>>(
    () => new Map()
  )
  const [demand, setDemandState] = useState<readonly SlidesThumbnailDemand[]>([])
  const [rendererEpoch, setRendererEpoch] = useState(0)
  const [lastError, setLastError] = useState<string | null>(null)
  const pagesRef = useRef<ReadonlyMap<number, SlidesThumbnailPage>>(pages)
  const rendererRef = useRef<IncrementalSvgDomRenderer | null>(null)
  const validPageIndicesRef = useRef<ReadonlySet<number>>(new Set())
  const renderedArtifactByPageRef = useRef(new Map<number, string>())
  const maximumDemandByPageRef = useRef(new Map<number, number>())
  const lastAccessByPageRef = useRef(new Map<number, number>())
  const accessSequenceRef = useRef(0)
  const requestGenerationRef = useRef(0)
  const lastLayoutSignatureRef = useRef<string | null>(null)
  const lastHandledStructuralRevisionRef = useRef<number | null>(null)
  const priorityArtifactRef = useRef<string | null>(null)
  const documentIdentity = `${state.workspace.rootPath}\u0000${state.workspace.mainFilePath}`
  const successfulRevision = state.preview.snapshot.sourceRevision
  const successfulRenderGeneration = state.preview.snapshot.renderGeneration
  const currentCompileRevision = createEditorCompileWorkspace(state).sourceRevision
  const successfulArtifact = `${successfulRevision}:${successfulRenderGeneration}`
  const pageLayoutSignature = pageInfos.map((page) =>
    `${page.pageIndex}:${page.pageSize.width}:${page.pageSize.height}`
  ).join('|')
  const validPageIndices = useMemo(
    () => new Set(pageInfos.map((page) => page.pageIndex)),
    [pageLayoutSignature]
  )
  pagesRef.current = pages
  validPageIndicesRef.current = validPageIndices

  const setDemand = useCallback((nextDemand: readonly SlidesThumbnailDemand[]): void => {
    const valid = validPageIndicesRef.current
    const requested = new Map<number, number>()
    for (const request of nextDemand) {
      const pageIndex = request.pageIndex
      if (
        !Number.isInteger(pageIndex) ||
        !valid.has(pageIndex) ||
        !Number.isFinite(request.pixelPerPt) ||
        request.pixelPerPt <= 0
      ) continue
      if (!requested.has(pageIndex) && requested.size >= slidesThumbnailCacheLimit) {
        continue
      }
      const quantizedDemand = quantizeSlidesThumbnailPixelPerPt(request.pixelPerPt)
      const stickyDemand = Math.max(
        maximumDemandByPageRef.current.get(pageIndex) ?? 0,
        quantizedDemand
      )
      maximumDemandByPageRef.current.set(pageIndex, stickyDemand)
      requested.set(pageIndex, Math.max(requested.get(pageIndex) ?? 0, stickyDemand))
    }
    const next = [...requested]
      .map(([pageIndex, pixelPerPt]) => ({ pageIndex, pixelPerPt }))
    for (const request of next) {
      lastAccessByPageRef.current.set(request.pageIndex, ++accessSequenceRef.current)
    }
    setDemandState((current) => sameThumbnailDemand(current, next) ? current : next)
  }, [])

  const attachRenderer = useCallback((renderer: IncrementalSvgDomRenderer | null): void => {
    if (rendererRef.current === renderer) return
    rendererRef.current = renderer
    setRendererEpoch((current) => current + 1)
  }, [])

  useEffect(() => {
    requestGenerationRef.current += 1
    renderedArtifactByPageRef.current.clear()
    maximumDemandByPageRef.current.clear()
    lastAccessByPageRef.current.clear()
    lastLayoutSignatureRef.current = null
    lastHandledStructuralRevisionRef.current = null
    priorityArtifactRef.current = null
    setLastError(null)
    setPages(new Map())
  }, [documentIdentity, enabled])

  useEffect(() => {
    for (const pageIndex of renderedArtifactByPageRef.current.keys()) {
      if (!validPageIndices.has(pageIndex)) {
        renderedArtifactByPageRef.current.delete(pageIndex)
        maximumDemandByPageRef.current.delete(pageIndex)
        lastAccessByPageRef.current.delete(pageIndex)
      }
    }
    setPages((current) => pruneUnavailablePages(current, validPageIndices))
  }, [pageLayoutSignature, validPageIndices])

  useEffect(() => {
    const generation = ++requestGenerationRef.current
    const renderer = rendererRef.current
    const canRender = enabled && renderer && state.preview.kind === 'typst' &&
      state.compileStatus === 'success' &&
      successfulRevision === currentCompileRevision && pageInfos.length > 0
    if (!canRender || !renderer || demand.length === 0) return

    if (lastLayoutSignatureRef.current !== pageLayoutSignature) {
      priorityArtifactRef.current = successfulArtifact
      lastLayoutSignatureRef.current = pageLayoutSignature
    }
    if (
      structuralRefreshAfterRevision !== null &&
      structuralRefreshAfterRevision !== lastHandledStructuralRevisionRef.current &&
      successfulRevision > structuralRefreshAfterRevision
    ) {
      priorityArtifactRef.current = successfulArtifact
      lastHandledStructuralRevisionRef.current = structuralRefreshAfterRevision
    }

    const pendingDemand = demand.filter(
      (request) =>
        renderedArtifactByPageRef.current.get(request.pageIndex) !== successfulArtifact ||
        readRenderedPixelPerPt(pagesRef.current.get(request.pageIndex)) <
          request.pixelPerPt
    )
    if (pendingDemand.length === 0) return
    const hasMissingPage = pendingDemand.some(
      (request) => !pagesRef.current.has(request.pageIndex)
    )
    const hasResolutionUpgrade = pendingDemand.some(
      (request) => readRenderedPixelPerPt(pagesRef.current.get(request.pageIndex)) <
        request.pixelPerPt
    )
    const delay = priorityArtifactRef.current === successfulArtifact || hasMissingPage ||
      hasResolutionUpgrade
      ? 0
      : slidesThumbnailContentDebounceMs
    let idleHandle: number | null = null
    const timeoutHandle = window.setTimeout(() => {
      const run = (): void => {
        void renderThumbnailPages({
          isCurrent: () => requestGenerationRef.current === generation,
          onFailure: (error) => {
            if (requestGenerationRef.current !== generation) return
            setLastError(formatThumbnailError(error))
          },
          onPage: (page, request) => {
            if (requestGenerationRef.current !== generation) return
            const renderedPage = { ...page, renderGeneration: successfulRenderGeneration }
            setLastError(null)
            renderedArtifactByPageRef.current.set(page.pageIndex, successfulArtifact)
            lastAccessByPageRef.current.set(page.pageIndex, ++accessSequenceRef.current)
            setPages((current) => mergeRenderedPage({
              current,
              demand,
              lastAccessByPage: lastAccessByPageRef.current,
              page: renderedPage,
              validPageIndices
            }))
          },
          demand: pendingDemand,
          renderer,
          sourceRevision: successfulRevision
        })
      }
      if (typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(run, { timeout: 180 })
      } else {
        run()
      }
    }, delay)

    return () => {
      window.clearTimeout(timeoutHandle)
      if (idleHandle !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleHandle)
      }
    }
  }, [
    demand,
    documentIdentity,
    enabled,
    pageInfos.length,
    pageLayoutSignature,
    rendererEpoch,
    currentCompileRevision,
    state.compileStatus,
    state.preview.kind,
    state.workspace.sourceRevision,
    structuralRefreshAfterRevision,
    successfulArtifact,
    successfulRenderGeneration,
    successfulRevision,
    validPageIndices
  ])

  return useMemo(
    () => ({
      attachRenderer,
      lastError,
      pages,
      rendererAttached: rendererRef.current !== null,
      setDemand
    }),
    [attachRenderer, lastError, pages, rendererEpoch, setDemand]
  )
}

async function renderThumbnailPages({
  demand,
  isCurrent,
  onFailure,
  onPage,
  renderer,
  sourceRevision
}: {
  demand: readonly SlidesThumbnailDemand[]
  isCurrent: () => boolean
  onFailure: (error: unknown) => void
  onPage: (
    page: IncrementalSvgThumbnailPage,
    request: SlidesThumbnailDemand
  ) => void
  renderer: IncrementalSvgDomRenderer
  sourceRevision: number
}): Promise<void> {
  for (const request of demand) {
    if (!isCurrent()) return
    try {
      const page = await renderer.renderThumbnailPage({
        pageIndex: request.pageIndex,
        pixelPerPt: request.pixelPerPt,
        sourceRevision
      })
      if (!isCurrent()) return
      if (page) {
        onPage(page, request)
      } else if (isCurrent()) {
        onFailure(new Error(
          `Thumbnail render session did not contain source revision ${sourceRevision}`
        ))
        return
      }
    } catch (error) {
      if (isCurrent()) onFailure(error)
      return
    }
  }
}

function mergeRenderedPage({
  current,
  demand,
  lastAccessByPage,
  page,
  validPageIndices
}: {
  current: ReadonlyMap<number, SlidesThumbnailPage>
  demand: readonly SlidesThumbnailDemand[]
  lastAccessByPage: ReadonlyMap<number, number>
  page: SlidesThumbnailPage
  validPageIndices: ReadonlySet<number>
}): ReadonlyMap<number, SlidesThumbnailPage> {
  if (!validPageIndices.has(page.pageIndex)) return current
  const next = new Map(current)
  next.set(page.pageIndex, page)
  const protectedPages = new Set(demand.map((request) => request.pageIndex))
  const evictable = [...next.keys()]
    .filter((pageIndex) => !protectedPages.has(pageIndex))
    .sort((left, right) =>
      (lastAccessByPage.get(left) ?? 0) - (lastAccessByPage.get(right) ?? 0)
    )
  while (next.size > slidesThumbnailCacheLimit && evictable.length > 0) {
    next.delete(evictable.shift()!)
  }
  return mapsHaveSamePages(current, next) ? current : next
}

function pruneUnavailablePages(
  current: ReadonlyMap<number, SlidesThumbnailPage>,
  validPageIndices: ReadonlySet<number>
): ReadonlyMap<number, SlidesThumbnailPage> {
  if ([...current.keys()].every((pageIndex) => validPageIndices.has(pageIndex))) return current
  return new Map([...current].filter(([pageIndex]) => validPageIndices.has(pageIndex)))
}

function mapsHaveSamePages(
  left: ReadonlyMap<number, SlidesThumbnailPage>,
  right: ReadonlyMap<number, SlidesThumbnailPage>
): boolean {
  if (left.size !== right.size) return false
  for (const [pageIndex, page] of left) {
    if (right.get(pageIndex) !== page) return false
  }
  return true
}

function sameThumbnailDemand(
  left: readonly SlidesThumbnailDemand[],
  right: readonly SlidesThumbnailDemand[]
): boolean {
  return left.length === right.length && left.every((request, index) =>
    request.pageIndex === right[index]?.pageIndex &&
    request.pixelPerPt === right[index]?.pixelPerPt
  )
}

function formatThumbnailError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function readRenderedPixelPerPt(page: SlidesThumbnailPage | undefined): number {
  if (!page || page.pageSize.width <= 0) return 0
  return (page.pixelWidth + 0.5) / page.pageSize.width
}

export function createSlidesThumbnailPixelPerPt({
  devicePixelRatio,
  displayWidth,
  pageWidth
}: {
  devicePixelRatio: number
  displayWidth: number
  pageWidth: number
}): number {
  if (displayWidth <= 0 || pageWidth <= 0 || devicePixelRatio <= 0) {
    return slidesThumbnailPixelPerPt
  }
  const desiredPpi = displayWidth * devicePixelRatio *
    slidesThumbnailResolutionOverscan / pageWidth * 72
  const ppi = slidesThumbnailPpiTiers.find((tier) => tier >= desiredPpi) ??
    slidesThumbnailMaximumPpi
  return ppi / 72
}

function quantizeSlidesThumbnailPixelPerPt(pixelPerPt: number): number {
  const requestedPpi = pixelPerPt * 72
  const ppi = slidesThumbnailPpiTiers.find((tier) => tier >= requestedPpi) ??
    slidesThumbnailMaximumPpi
  return ppi / 72
}
