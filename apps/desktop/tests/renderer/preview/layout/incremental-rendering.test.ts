import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'vitest'

import { createLayoutTestPaths } from './helpers'

const paths = createLayoutTestPaths()

describe('Typst preview layout CSS: incremental rendering', () => {
  test('queues compile requests latest-only instead of starting concurrent sidecar renders', () => {
    const appSource = (readFileSync(paths.appPath, 'utf8') + readFileSync(paths.appSurfacePath, 'utf8'))
    const compileUseQueueSource = readFileSync(paths.compileUseQueuePath, 'utf8')
    const documentCompileQueueSource = readFileSync(
      paths.documentCompileQueuePath,
      'utf8'
    )
    const compileQueueSource = [
      appSource,
      documentCompileQueueSource,
      compileUseQueueSource
    ].join('\n')

    expect(appSource).toContain('useDocumentCompileQueue')
    expect(documentCompileQueueSource).toContain('useEditorCompileQueue')
    expect(compileUseQueueSource).toContain('createLatestOnlyAsyncQueue')
    expect(compileUseQueueSource).toContain('compileQueueRef')
    expect(compileUseQueueSource).toContain('compileQueueRef.current?.enqueue')
    expect(compileUseQueueSource).toContain('compileToIncrementalSvgFrame')
    expect(compileQueueSource).not.toContain('compileToSvgPagePatch')
    expect(compileUseQueueSource).toContain('getKey: (request) => request.queueKey')
    expect(compileUseQueueSource).not.toContain('void documentIntelligence\n        .compileToIncrementalSvgFrame')
  })

  test('does not schedule a compile for document selection-only state changes', () => {
    const compileUseQueueSource = readFileSync(paths.compileUseQueuePath, 'utf8')
    const schedulingEffectMatch = compileUseQueueSource.match(
      /useEffect\(\(\) => \{[\s\S]*?const request = createEditorCompileQueueRequest\(editorState\)[\s\S]*?\n  \}, \[([\s\S]*?)\]\)/u
    )
    const schedulingEffectDeps = schedulingEffectMatch?.[1] ?? ''

    expect(schedulingEffectMatch).not.toBeNull()
    expect(schedulingEffectDeps).toContain('compileRequestKey')
    expect(schedulingEffectDeps).not.toMatch(/\beditorState\b/u)
  })

  test('does not expose the old SVG page patch fallback through the desktop app boundary', () => {
    const appSource = (readFileSync(paths.appPath, 'utf8') + readFileSync(paths.appSurfacePath, 'utf8'))
    const preloadSource = readFileSync(paths.preloadIndexPath, 'utf8')
    const serviceSource = readFileSync(paths.mainDocumentIntelligenceServicePath, 'utf8')
    const sharedSource = readFileSync(paths.sharedDocumentIntelligencePath, 'utf8')
    const desktopBoundarySource = `${appSource}\n${preloadSource}\n${serviceSource}\n${sharedSource}`

    expect(desktopBoundarySource).toContain('compileToIncrementalSvgFrame')
    expect(desktopBoundarySource).not.toContain('compileToSvgPagePatch')
    expect(desktopBoundarySource).not.toContain('RenderedSvgPagePatch')
  })

  test('rehydrates the incremental SVG DOM with a full frame after PreviewPane remounts', () => {
    const appSource = (readFileSync(paths.appPath, 'utf8') + readFileSync(paths.appSurfacePath, 'utf8'))
    const compileUseQueueSource = readFileSync(paths.compileUseQueuePath, 'utf8')
    const rendererSource = readFileSync(
      paths.incrementalSvgDocumentRendererPath,
      'utf8'
    )
    const compileQueueSource = `${appSource}\n${compileUseQueueSource}`

    expect(appSource).toContain('handleIncrementalSvgRendererReset')
    expect(compileQueueSource).toContain('forceFullRender: true')
    expect(rendererSource).toContain("incrementalSvgRenderJob.frame.frameKind !== 'new'")
    expect(rendererSource).toContain('rootElement.querySelector')
    expect(appSource).toContain('onIncrementalSvgRendererReset={handleIncrementalSvgRendererReset}')
  })

  test('does not surface incremental SVG DOM render errors as Typst compile failures', () => {
    const compileUseQueueSource = readFileSync(paths.compileUseQueuePath, 'utf8')
    const renderErrorHandlerStart = compileUseQueueSource.indexOf(
      'const handleIncrementalSvgRenderError'
    )
    const renderErrorHandlerEnd = compileUseQueueSource.indexOf(
      'const handleIncrementalSvgRendererReset',
      renderErrorHandlerStart
    )
    const renderErrorHandlerSource = compileUseQueueSource.slice(
      renderErrorHandlerStart,
      renderErrorHandlerEnd
    )

    expect(renderErrorHandlerStart).not.toBe(-1)
    expect(renderErrorHandlerEnd).not.toBe(-1)
    expect(renderErrorHandlerSource).toContain('request.baseSourceRevision !== null')
    expect(renderErrorHandlerSource).toContain('forceFullRender: true')
    expect(renderErrorHandlerSource).not.toContain('markEditorCompileFailed')
    expect(renderErrorHandlerSource).not.toContain('createCompileErrorSummary')
  })

  test('drops the incremental SVG DOM renderer before requesting full-frame recovery', () => {
    const rendererSource = readFileSync(
      paths.incrementalSvgDocumentRendererPath,
      'utf8'
    )
    const renderEffectCatchMatch = rendererSource.match(
      /void applyFrame\(\)\.catch\(\(error\) => \{[\s\S]*?\n    \}\)/u
    )
    const renderEffectCatchSource = renderEffectCatchMatch?.[0] ?? ''

    expect(rendererSource).toContain('const reset = useCallback(({')
    expect(rendererSource).toContain('rendererRef.current = null')
    expect(rendererSource).toContain('rendererRef.current?.dispose({ clearRoot })')
    expect(renderEffectCatchSource).toContain(
      'reset({ clearRoot: false })'
    )
    expect(
      renderEffectCatchSource.indexOf(
        'reset({ clearRoot: false })'
      )
    ).toBeLessThan(
      renderEffectCatchSource.indexOf('onIncrementalSvgRenderError')
    )
  })

  test('keeps the incremental SVG DOM renderer on full-window rendering until page cache exists', () => {
    const rendererSource = readFileSync(
      paths.incrementalSvgDocumentRendererPath,
      'utf8'
    )

    expect(rendererSource).not.toContain('createPreviewIncrementalSvgRenderWindow')
    expect(rendererSource).not.toContain('createIncrementalSvgRenderWindowForViewport')
    expect(rendererSource).toContain('renderer.applyFrame(incrementalSvgRenderJob.frame)')
    expect(rendererSource).not.toContain(
      'renderer.applyFrame(incrementalSvgRenderJob.frame, renderWindow)'
    )
  })

  test('does not patch the single incremental SVG root with scroll-only viewport windows', () => {
    const appSource = (readFileSync(paths.appPath, 'utf8') + readFileSync(paths.appSurfacePath, 'utf8'))

    expect(appSource).not.toContain('incrementalSvgViewportRenderKeyRef')
    expect(appSource).not.toContain('incrementalSvgViewportRenderFrameRef')
    expect(appSource).not.toContain('scheduleIncrementalSvgViewportRender')
    expect(appSource).not.toContain('renderer.renderWindow(renderWindow)')
    expect(appSource).not.toContain('onScroll={handleDocumentSurfaceScroll}')
  })
})
