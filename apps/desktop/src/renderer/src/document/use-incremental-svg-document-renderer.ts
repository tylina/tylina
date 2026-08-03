import { useCallback, useEffect, useRef, type RefObject } from 'react'

import {
  createIncrementalSvgDomRenderer,
  type IncrementalSvgDomRenderer
} from '../preview/incremental-svg-dom-renderer'
import { createIncrementalSvgRenderStateResult } from './preview-overlays'
import {
  IncrementalSvgRenderInterruptedError,
  type IncrementalSvgRenderJob,
  type PreviewPaneProps
} from './preview-pane-types'

export function useIncrementalSvgDocumentRenderer({
  attachThumbnailRenderer,
  incrementalSvgRenderJob,
  onIncrementalSvgRenderResult,
  onIncrementalSvgRenderError,
  onIncrementalSvgRendererReset,
  previewKind,
  renderModeKey,
  svgPages
}: {
  attachThumbnailRenderer?: (renderer: IncrementalSvgDomRenderer | null) => void
  incrementalSvgRenderJob?: IncrementalSvgRenderJob | null
  onIncrementalSvgRenderResult?: PreviewPaneProps['onIncrementalSvgRenderResult']
  onIncrementalSvgRenderError?: PreviewPaneProps['onIncrementalSvgRenderError']
  onIncrementalSvgRendererReset?: PreviewPaneProps['onIncrementalSvgRendererReset']
  previewKind: PreviewPaneProps['previewKind']
  renderModeKey: boolean
  svgPages: PreviewPaneProps['svgPages']
}): RefObject<HTMLDivElement | null> {
  const rootRef = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<IncrementalSvgDomRenderer | null>(null)
  const handledJobRef = useRef<IncrementalSvgRenderJob | null>(null)
  const rehydrateRequestKeyRef = useRef<string | null>(null)
  const attachThumbnailRendererRef = useRef(attachThumbnailRenderer)
  attachThumbnailRendererRef.current = attachThumbnailRenderer

  const reset = useCallback(({
    clearRoot = true
  }: {
    clearRoot?: boolean
  } = {}): void => {
    attachThumbnailRendererRef.current?.(null)
    rendererRef.current?.dispose({ clearRoot })
    rendererRef.current = null
    handledJobRef.current = null
    rehydrateRequestKeyRef.current = null
  }, [])

  useEffect(() => () => reset(), [reset])

  useEffect(() => {
    attachThumbnailRenderer?.(rendererRef.current)
    return () => attachThumbnailRenderer?.(null)
  }, [attachThumbnailRenderer])

  useEffect(() => {
    if (
      !incrementalSvgRenderJob ||
      !onIncrementalSvgRenderResult ||
      !onIncrementalSvgRenderError
    ) return

    const rootElement = rootRef.current
    if (!rootElement) return
    if (
      !rendererRef.current &&
      incrementalSvgRenderJob.frame.frameKind !== 'new'
    ) {
      onIncrementalSvgRenderError(
        incrementalSvgRenderJob.request,
        new Error('Cannot merge an incremental SVG frame without its render session')
      )
      return
    }
    if (handledJobRef.current === incrementalSvgRenderJob) return

    let cancelled = false
    let settled = false
    const applyFrame = async (): Promise<void> => {
      const existingRenderer = rendererRef.current
      const renderer = existingRenderer ??
        (await createIncrementalSvgDomRenderer({
          rootElement,
          performanceObserver: window.__tylinaIncrementalSvgPerformanceObserver
        }))
      if (cancelled) {
        if (!existingRenderer) renderer.dispose()
        return
      }

      rendererRef.current = renderer
      const renderResult = await renderer.applyFrame(incrementalSvgRenderJob.frame)
      if (cancelled) return

      attachThumbnailRenderer?.(renderer)
      settled = true
      handledJobRef.current = incrementalSvgRenderJob
      rehydrateRequestKeyRef.current = null
      onIncrementalSvgRenderResult(
        incrementalSvgRenderJob.request,
        createIncrementalSvgRenderStateResult(renderResult)
      )
    }

    void applyFrame().catch((error) => {
      if (cancelled) return
      settled = true
      reset({ clearRoot: false })
      onIncrementalSvgRenderError(incrementalSvgRenderJob.request, error)
    })

    return () => {
      cancelled = true
      if (!settled) {
        onIncrementalSvgRenderError(
          incrementalSvgRenderJob.request,
          new IncrementalSvgRenderInterruptedError()
        )
      }
    }
  }, [
    incrementalSvgRenderJob,
    attachThumbnailRenderer,
    onIncrementalSvgRenderResult,
    onIncrementalSvgRenderError,
    renderModeKey,
    reset
  ])

  useEffect(() => {
    if (
      previewKind !== 'typst' ||
      incrementalSvgRenderJob ||
      !onIncrementalSvgRendererReset ||
      svgPages.length === 0
    ) return

    const rootElement = rootRef.current
    if (!rootElement || rootElement.querySelector('svg')) return
    const rehydrateKey = svgPages
      .map((page) => [
        page.pageIndex,
        page.pageSize.width,
        page.pageSize.height
      ].join(':'))
      .join('|')
    if (rehydrateRequestKeyRef.current === rehydrateKey) return

    rehydrateRequestKeyRef.current = rehydrateKey
    onIncrementalSvgRendererReset()
  }, [
    previewKind,
    incrementalSvgRenderJob,
    onIncrementalSvgRendererReset,
    svgPages
  ])

  return rootRef
}
