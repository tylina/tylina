// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  documentPageDragScrollDelta,
  resolvePreviewPagePointFromGeometry
} from '../../../../../packages/editor/src/document/preview-page-drag'
import {
  PreviewPane,
  type PreviewPagePointerPoint
} from '../../../../../packages/editor/src/document/preview-pane'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  vi.restoreAllMocks()
})

describe('Document preview page drag', () => {
  test('resolves the physical page under the pointer and clamps page gaps', () => {
    const pages = [
      {
        pageIndex: 0,
        pageSize: { width: 100, height: 100 },
        pageRect: { left: 20, top: 10, width: 100, height: 100 }
      },
      {
        pageIndex: 1,
        pageSize: { width: 200, height: 200 },
        pageRect: { left: 20, top: 130, width: 100, height: 100 }
      }
    ]

    expect(resolvePreviewPagePointFromGeometry({
      clientPoint: { x: 70, y: 180 },
      pages
    })).toEqual({
      pageIndex: 1,
      pagePoint: { x: 100, y: 100 }
    })
    expect(resolvePreviewPagePointFromGeometry({
      clientPoint: { x: 200, y: 124 },
      pages
    })).toEqual({
      pageIndex: 1,
      pagePoint: { x: 200, y: 0 }
    })
  })

  test('uses proportional edge scrolling and keeps scrolling just outside the surface', () => {
    expect(documentPageDragScrollDelta({ clientY: 100, top: 100, bottom: 300 }))
      .toBe(-18)
    expect(documentPageDragScrollDelta({ clientY: 128, top: 100, bottom: 300 }))
      .toBe(-9)
    expect(documentPageDragScrollDelta({ clientY: 200, top: 100, bottom: 300 }))
      .toBe(0)
    expect(documentPageDragScrollDelta({ clientY: 272, top: 100, bottom: 300 }))
      .toBe(9)
    expect(documentPageDragScrollDelta({ clientY: 320, top: 100, bottom: 300 }))
      .toBe(18)
  })

  test('routes a captured pointer move and release to the actual second page', async () => {
    const onPageDragMove = vi.fn()
    const onPageDragEnd = vi.fn(async () => undefined)
    const view = await mountTwoPagePreview({ onPageDragMove, onPageDragEnd })
    setSurfaceRect(view.surface, { top: 0, height: 300 })
    setPageRects(view.pages, () => [0, 120])

    await dragPointer({
      page: view.pages[0]!,
      pointerId: 7,
      startY: 50,
      moveY: 150,
      endY: 160
    })

    expect(onPageDragMove).toHaveBeenLastCalledWith({
      pageIndex: 1,
      pagePoint: { x: 50, y: 30 },
      clientPoint: { x: 50, y: 150 },
      shiftKey: false
    })
    expect(onPageDragEnd).toHaveBeenCalledWith({
      pageIndex: 1,
      pagePoint: { x: 50, y: 40 },
      clientPoint: { x: 50, y: 160 },
      shiftKey: false
    })
  })

  test('cancels a captured drag when no current page geometry can own the point', async () => {
    const onPageDragMove = vi.fn()
    const onPageDragEnd = vi.fn(async () => undefined)
    const onPageDragCancel = vi.fn()
    const view = await mountTwoPagePreview({
      onPageDragMove,
      onPageDragEnd,
      onPageDragCancel
    })
    setSurfaceRect(view.surface, { top: 0, height: 300 })
    setPageRects(view.pages, () => [0, 120])

    await act(async () => {
      dispatchPointer(view.pages[0]!, 'pointerdown', {
        button: 0,
        buttons: 1,
        clientY: 50,
        pointerId: 8
      })
    })
    for (const page of view.pages) {
      page.getBoundingClientRect = () => DOMRect.fromRect({
        x: 0,
        y: 0,
        width: 0,
        height: 0
      })
    }

    await act(async () => {
      dispatchPointer(view.pages[0]!, 'pointermove', {
        buttons: 1,
        clientY: 150,
        pointerId: 8
      })
      dispatchPointer(view.pages[0]!, 'pointerup', {
        button: 0,
        buttons: 0,
        clientY: 160,
        pointerId: 8
      })
      await Promise.resolve()
    })

    expect(onPageDragMove).not.toHaveBeenCalled()
    expect(onPageDragEnd).not.toHaveBeenCalled()
    expect(onPageDragCancel).toHaveBeenCalledOnce()
  })

  test.each(['pointerup', 'pointercancel'] as const)(
    're-resolves the stationary pointer and stops on %s', async (stopEvent) => {
    const frames = installAnimationFrameQueue()
    const onPageDragMove = vi.fn()
    const onPageDragEnd = vi.fn(async () => undefined)
    const onPageDragCancel = vi.fn()
    const view = await mountTwoPagePreview({ onPageDragMove, onPageDragEnd, onPageDragCancel })
    setSurfaceRect(view.surface, { top: 0, height: 200 })
    Object.defineProperties(view.surface, {
      clientHeight: { configurable: true, value: 200 },
      scrollHeight: { configurable: true, value: 800 }
    })
    setPageRects(view.pages, () => [
      -view.surface.scrollTop,
      120 - view.surface.scrollTop
    ])

    await act(async () => {
      dispatchPointer(view.pages[0]!, 'pointerdown', {
        button: 0,
        buttons: 1,
        clientY: 50,
        pointerId: 9
      })
      dispatchPointer(view.pages[0]!, 'pointermove', {
        buttons: 1,
        clientY: 198,
        pointerId: 9
      })
    })
    expect(frames.pending()).toBe(1)
    expect(onPageDragMove).toHaveBeenLastCalledWith(expect.objectContaining({
      pageIndex: 1,
      pagePoint: { x: 50, y: 78 }
    }))

    act(() => frames.flush())
    expect(view.surface.scrollTop).toBe(18)
    expect(onPageDragMove).toHaveBeenLastCalledWith(expect.objectContaining({
      pageIndex: 1,
      pagePoint: { x: 50, y: 96 }
    }))
    expect(frames.pending()).toBe(1)

    await act(async () => {
      dispatchPointer(view.pages[0]!, stopEvent, {
        button: 0,
        buttons: 0,
        clientY: 198,
        pointerId: 9
      })
      await Promise.resolve()
    })
    expect(frames.pending()).toBe(0)
    act(() => frames.flush())
    expect(view.surface.scrollTop).toBe(18)
    expect(onPageDragCancel).toHaveBeenCalledTimes(stopEvent === 'pointercancel' ? 1 : 0)
    expect(onPageDragEnd).toHaveBeenCalledTimes(stopEvent === 'pointerup' ? 1 : 0)
    await act(async () => {
      dispatchPointer(view.pages[0]!, 'pointerdown', {
        button: 0, buttons: 1, clientY: 50, pointerId: 10
      })
      dispatchPointer(view.pages[0]!, 'pointermove', {
        buttons: 1, clientY: 198, pointerId: 10
      })
    })
    expect(frames.pending()).toBe(1)
    act(() => frames.flush())
    expect(view.surface.scrollTop).toBe(36)
  })

  test('scrolls the zoomable Slides stage while extending a page selection', async () => {
    const frames = installAnimationFrameQueue()
    const onPageDragMove = vi.fn()
    const onPageDragEnd = vi.fn(async () => undefined)
    const view = await mountSlidesPreview({ onPageDragMove, onPageDragEnd })
    setSurfaceRect(view.surface, { top: 0, height: 500 })
    setSurfaceRect(view.stage, { top: 100, height: 200 })
    Object.defineProperties(view.stage, {
      clientHeight: { configurable: true, value: 200 },
      scrollHeight: { configurable: true, value: 800 }
    })
    setPageRects([view.page], () => [-view.stage.scrollTop + 100])

    await act(async () => {
      dispatchPointer(view.page, 'pointerdown', {
        button: 0,
        buttons: 1,
        clientY: 150,
        pointerId: 12
      })
      dispatchPointer(view.page, 'pointermove', {
        buttons: 1,
        clientY: 298,
        pointerId: 12
      })
    })
    expect(frames.pending()).toBe(1)

    act(() => frames.flush())

    expect(view.stage.scrollTop).toBe(18)
    expect(view.surface.scrollTop).toBe(0)
  })
})

async function mountSlidesPreview({
  onPageDragMove,
  onPageDragEnd
}: {
  onPageDragMove: (point: PreviewPagePointerPoint) => void
  onPageDragEnd: (point: PreviewPagePointerPoint) => Promise<void>
}): Promise<{
  surface: HTMLElement
  stage: HTMLElement
  page: HTMLElement
}> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root?.render(
    <PreviewPane
      svgPages={[{
        pageIndex: 0,
        pageSize: { width: 160, height: 90 },
        pageOffset: { x: 0, y: 0 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
      }]}
      slidesModeEnabled
      documentWhitespaceHint={null}
      whitespaceHintDisplay={null}
      selectedRenderedPositions={[]}
      selectedRenderedSelectionBoxes={[]}
      sourceLensDraft={null}
      canCommitSourceLensDraft={false}
      canOpenSourceLens
      sourceLensLanguageContext={null}
      isSourceLensLanguageServiceDocumentSynced={false}
      sourceEditorLanguageServiceSession={null}
      sourceEditorDiagnosticMarkers={[]}
      previewKind="typst"
      compileStatus="success"
      compileError={null}
      onPageDragStart={() => undefined}
      onPageDragMove={onPageDragMove}
      onPageDragEnd={onPageDragEnd}
    />
  ))
  const surface = container.querySelector<HTMLElement>('.documentSurface')!
  const stage = container.querySelector<HTMLElement>('.documentPreviewStage')!
  const page = container.querySelector<HTMLElement>('.typstPage')!
  const capturedPointers = new Set<number>()
  page.setPointerCapture = vi.fn((pointerId: number) => capturedPointers.add(pointerId))
  page.hasPointerCapture = vi.fn((pointerId: number) => capturedPointers.has(pointerId))
  page.releasePointerCapture = vi.fn((pointerId: number) => {
    capturedPointers.delete(pointerId)
  })
  return { surface, stage, page }
}

async function mountTwoPagePreview({
  onPageDragMove,
  onPageDragEnd,
  onPageDragCancel
}: {
  onPageDragMove: (point: PreviewPagePointerPoint) => void
  onPageDragEnd: (point: PreviewPagePointerPoint) => Promise<void>
  onPageDragCancel?: () => void
}): Promise<{
  surface: HTMLElement
  pages: HTMLElement[]
}> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root?.render(
    <PreviewPane
      svgPages={[
        {
          pageIndex: 0,
          pageSize: { width: 100, height: 100 },
          pageOffset: { x: 0, y: 0 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
        },
        {
          pageIndex: 1,
          pageSize: { width: 100, height: 100 },
          pageOffset: { x: 0, y: 120 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
        }
      ]}
      documentWhitespaceHint={null}
      whitespaceHintDisplay={null}
      selectedRenderedPositions={[]}
      selectedRenderedSelectionBoxes={[]}
      sourceLensDraft={null}
      canCommitSourceLensDraft={false}
      canOpenSourceLens
      sourceLensLanguageContext={null}
      isSourceLensLanguageServiceDocumentSynced={false}
      sourceEditorLanguageServiceSession={null}
      sourceEditorDiagnosticMarkers={[]}
      previewKind="typst"
      compileStatus="success"
      compileError={null}
      onPageDragStart={() => undefined}
      onPageDragMove={onPageDragMove}
      onPageDragEnd={onPageDragEnd}
      onPageDragCancel={onPageDragCancel}
    />
  ))
  const surface = container.querySelector<HTMLElement>('.documentSurface')!
  const pages = [...container.querySelectorAll<HTMLElement>('.typstPage')]
  const capturedPointers = new Set<number>()
  for (const page of pages) {
    page.setPointerCapture = vi.fn((pointerId: number) => {
      capturedPointers.add(pointerId)
    })
    page.hasPointerCapture = vi.fn((pointerId: number) => capturedPointers.has(pointerId))
    page.releasePointerCapture = vi.fn((pointerId: number) => {
      capturedPointers.delete(pointerId)
    })
  }
  return { surface, pages }
}

function setSurfaceRect(
  surface: HTMLElement,
  { top, height }: { top: number; height: number }
): void {
  surface.getBoundingClientRect = () => DOMRect.fromRect({
    x: 0,
    y: top,
    width: 100,
    height
  })
}

function setPageRects(
  pages: HTMLElement[],
  tops: () => number[]
): void {
  pages.forEach((page, index) => {
    page.getBoundingClientRect = () => DOMRect.fromRect({
      x: 0,
      y: tops()[index],
      width: 100,
      height: 100
    })
  })
}

async function dragPointer({
  page,
  pointerId,
  startY,
  moveY,
  endY
}: {
  page: HTMLElement
  pointerId: number
  startY: number
  moveY: number
  endY: number
}): Promise<void> {
  await act(async () => {
    dispatchPointer(page, 'pointerdown', {
      button: 0,
      buttons: 1,
      clientY: startY,
      pointerId
    })
    dispatchPointer(page, 'pointermove', {
      buttons: 1,
      clientY: moveY,
      pointerId
    })
    dispatchPointer(page, 'pointerup', {
      button: 0,
      buttons: 0,
      clientY: endY,
      pointerId
    })
    await Promise.resolve()
  })
}

function dispatchPointer(
  target: HTMLElement,
  type: string,
  init: PointerEventInit
): void {
  target.dispatchEvent(new PointerEvent(type, {
    bubbles: true,
    clientX: 50,
    ...init
  }))
}

function installAnimationFrameQueue(): {
  pending(): number
  flush(): void
} {
  let nextId = 0
  const callbacks = new Map<number, FrameRequestCallback>()
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    const id = ++nextId
    callbacks.set(id, callback)
    return id
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    callbacks.delete(id)
  })
  return {
    pending: () => callbacks.size,
    flush() {
      const current = [...callbacks.values()]
      callbacks.clear()
      for (const callback of current) callback(performance.now())
    }
  }
}
