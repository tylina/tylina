// @vitest-environment happy-dom

import { act, useRef } from 'react'
import type { JSX } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { useDocumentScrollReveal } from '../../../src/renderer/src/document/use-document-scroll-reveal'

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
})

function ScrollRevealHarness({
  revealKey,
  scrollTo
}: {
  revealKey: string
  scrollTo: (options: ScrollToOptions) => void
}): JSX.Element {
  const surfaceRef = useRef<HTMLElement | null>(null)
  useDocumentScrollReveal({
    documentSurfaceRef: surfaceRef,
    previewKind: 'typst',
    slidesModeEnabled: false,
    alignment: 'nearest',
    feedbackRevealKey: revealKey,
    caretMappingPending: false,
    selectionMappingPending: false,
    sourceLensDraft: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    documentFindOverlayBoxes: []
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
        data-testid="source-selection-box"
        data-primary="true"
        ref={(element) => {
          if (!element) return
          element.getBoundingClientRect = () => DOMRect.fromRect({
            x: 80,
            y: 800 - (surfaceRef.current?.scrollTop ?? 0),
            width: 180,
            height: 24
          })
        }}
      />
    </section>
  )
}
