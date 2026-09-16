// @vitest-environment happy-dom

import { act, useRef } from 'react'
import type { JSX } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { useDocumentScrollReveal } from '../../src/document/use-document-scroll-reveal'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  root = null
})

describe('Document feedback reveal', () => {
  test('reveals the same node again when Nodes issues a new focus request key', async () => {
    const scrollTo = vi.fn<(options: ScrollToOptions) => void>()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <ScrollRevealHarness revealKey="node:17:focus:1" scrollTo={scrollTo} />
    ))
    const surface = container.querySelector<HTMLElement>('[data-scroll-surface]')!
    expect(scrollTo).toHaveBeenCalledOnce()
    expect(surface.scrollTop).toBeGreaterThan(0)

    scrollTo.mockClear()
    surface.scrollTop = 0
    await act(async () => root?.render(
      <ScrollRevealHarness revealKey="node:17:focus:1" scrollTo={scrollTo} />
    ))
    expect(scrollTo).not.toHaveBeenCalled()

    await act(async () => root?.render(
      <ScrollRevealHarness revealKey="node:17:focus:2" scrollTo={scrollTo} />
    ))
    expect(scrollTo).toHaveBeenCalledOnce()
    expect(surface.scrollTop).toBeGreaterThan(0)
  })

  test('reveals a caret when an owned editor removal changes its geometry', async () => {
    const scrollTo = vi.fn<(options: ScrollToOptions) => void>()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <ScrollRevealHarness
        revealKey="preamble-exit"
        initialScrollTop={160}
        targetY={180}
        scrollTo={scrollTo}
      />
    ))
    const surface = container.querySelector<HTMLElement>('[data-scroll-surface]')!
    scrollTo.mockClear()

    await act(async () => root?.render(
      <ScrollRevealHarness
        revealKey="preamble-exit"
        initialScrollTop={160}
        targetY={20}
        scrollTo={scrollTo}
      />
    ))

    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }))
    expect(surface.scrollTop).toBe(0)
  })

  test('reveals an offscreen external edit without a chasing scroll animation', async () => {
    const scrollTo = vi.fn<(options: ScrollToOptions) => void>()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <ScrollRevealHarness
        revealKey="selection"
        externalRevealKey="external:1:2"
        scrollTo={scrollTo}
      />
    ))

    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: 'auto' })
    )
  })

  test('keeps the viewport still while an external edit remains partly visible', async () => {
    const scrollTo = vi.fn<(options: ScrollToOptions) => void>()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <ScrollRevealHarness
        revealKey="selection"
        externalRevealKey="external:1:2"
        externalTargetY={228}
        scrollTo={scrollTo}
      />
    ))

    expect(scrollTo).not.toHaveBeenCalled()
  })

  test('does not move a visible pointer target between the two clicks of a double click', async () => {
    const scrollTo = vi.fn<(options: ScrollToOptions) => void>()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <ScrollRevealHarness
        revealKey="before-pointer"
        caretMappingPending
        initialScrollTop={100}
        targetY={120}
        scrollTo={scrollTo}
      />
    ))
    const surface = container.querySelector<HTMLElement>('[data-scroll-surface]')!
    surface.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))

    await act(async () => root?.render(
      <ScrollRevealHarness
        revealKey="pointer-caret"
        initialScrollTop={100}
        targetY={120}
        scrollTo={scrollTo}
      />
    ))

    expect(scrollTo).not.toHaveBeenCalled()
    expect(surface.scrollTop).toBe(100)

    await act(async () => root?.render(
      <ScrollRevealHarness
        revealKey="keyboard-caret"
        initialScrollTop={100}
        targetY={120}
        scrollTo={scrollTo}
      />
    ))
    expect(scrollTo).toHaveBeenCalledOnce()
    expect(surface.scrollTop).toBeLessThan(100)
  })

  test('does not retain pointer ownership after a pointer moves to other chrome', async () => {
    const scrollTo = vi.fn<(options: ScrollToOptions) => void>()
    const container = document.createElement('div')
    const otherChrome = document.createElement('button')
    document.body.append(container, otherChrome)
    root = createRoot(container)

    await act(async () => root?.render(
      <ScrollRevealHarness
        revealKey="before-pointer"
        caretMappingPending
        initialScrollTop={100}
        targetY={120}
        scrollTo={scrollTo}
      />
    ))
    const surface = container.querySelector<HTMLElement>('[data-scroll-surface]')!
    surface.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    otherChrome.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))

    await act(async () => root?.render(
      <ScrollRevealHarness
        revealKey="sidebar-request"
        initialScrollTop={100}
        targetY={120}
        scrollTo={scrollTo}
      />
    ))

    expect(scrollTo).toHaveBeenCalledOnce()
  })
})

function ScrollRevealHarness({
  revealKey,
  externalRevealKey = null,
  externalTargetY = 800,
  caretMappingPending = false,
  initialScrollTop = 0,
  targetY = externalTargetY,
  scrollTo
}: {
  revealKey: string
  externalRevealKey?: string | null
  externalTargetY?: number
  caretMappingPending?: boolean
  initialScrollTop?: number
  targetY?: number
  scrollTo: (options: ScrollToOptions) => void
}): JSX.Element {
  const surfaceRef = useRef<HTMLElement | null>(null)
  useDocumentScrollReveal({
    documentSurfaceRef: surfaceRef,
    previewKind: 'typst',
    previewLayoutKey: 'page:0',
    slidesModeEnabled: false,
    alignment: 'nearest',
    feedbackRevealKey: revealKey,
    caretMappingPending,
    selectionMappingPending: false,
    sourceLensDraft: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    documentFindOverlayBoxes: [],
    externalEditTransitionBoxes: externalRevealKey
      ? [{ pageIndex: 0, x: 80, y: 800, width: 180, height: 24 }]
      : [],
    externalEditTransitionRevealKey: externalRevealKey
  })

  return (
    <section
      data-scroll-surface
      ref={(element) => {
        surfaceRef.current = element
        if (!element) return
        Object.defineProperties(element, {
          clientWidth: { configurable: true, value: 640 },
          clientHeight: { configurable: true, value: 240 }
        })
        if (element.dataset.scrollInitialized !== 'true') {
          element.scrollTop = initialScrollTop
          element.dataset.scrollInitialized = 'true'
        }
        element.getBoundingClientRect = () => DOMRect.fromRect({
          x: 0,
          y: 0,
          width: 640,
          height: 240
        })
        element.scrollTo = (options): void => {
          if (typeof options !== 'object') return
          if (typeof options.left === 'number') element.scrollLeft = options.left
          if (typeof options.top === 'number') element.scrollTop = options.top
          scrollTo(options)
        }
      }}
    >
      <span
        data-testid={externalRevealKey
          ? 'external-edit-transition-box'
          : 'source-selection-box'}
        data-primary="true"
        ref={(element) => {
          if (!element) return
          element.getBoundingClientRect = () => DOMRect.fromRect({
            x: 80,
            y: targetY - (surfaceRef.current?.scrollTop ?? 0),
            width: 180,
            height: 24
          })
        }}
      />
    </section>
  )
}
