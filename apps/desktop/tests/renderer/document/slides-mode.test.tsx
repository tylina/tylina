// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  SlidesModeControls,
  useSlidesModeController
} from '../../../src/renderer/src/document/slides-mode'
import { PreviewPane } from '../../../src/renderer/src/document/preview-pane'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const pages = [
  { pageIndex: 0, pageSize: { width: 160, height: 90 } },
  { pageIndex: 1, pageSize: { width: 160, height: 90 } },
  { pageIndex: 2, pageSize: { width: 160, height: 90 } }
]

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('Slides Mode document navigation', () => {
  test('mounts only the current interactive page over the fitted shared SVG viewport', async () => {
    const onKeyDown = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(
        <PreviewPane
          lines={[]}
          svgPages={[
            {
              pageIndex: 0,
              pageSize: { width: 160, height: 90 },
              pageOffset: { x: 20, y: 0 },
              svg: ''
            },
            {
              pageIndex: 1,
              pageSize: { width: 160, height: 90 },
              pageOffset: { x: 20, y: 95 },
              svg: ''
            }
          ]}
          slidesModeEnabled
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
          previewKind="typst"
          compileStatus="success"
          compileError={null}
          onKeyDown={onKeyDown}
        />
      )
    })

    const surface = container.querySelector('[data-testid="document-preview"]')!
    expect(surface.getAttribute('data-slides-mode')).toBe('true')
    expect(surface.getAttribute('data-slides-page-index')).toBe('0')
    expect(container.querySelectorAll('.typstPage')).toHaveLength(1)
    expect(container.querySelector('.typstPage')?.getAttribute('data-page-index')).toBe('0')
    expect((container.querySelector('.typstIncrementalSvgRoot') as HTMLElement).style.left)
      .toBe('-12.5%')

    await pressKey(surface, 'ArrowRight')
    expect(onKeyDown).toHaveBeenCalledOnce()
    expect(surface.getAttribute('data-slides-page-index')).toBe('0')

    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[aria-label="Next slide"]')?.click()
    })
    expect(surface.getAttribute('data-slides-page-index')).toBe('1')
    expect(container.querySelectorAll('.typstPage')).toHaveLength(1)
    expect(container.querySelector('.typstPage')?.getAttribute('data-page-index')).toBe('1')
  })

  test('follows changed document feedback but leaves control-only page changes alone', async () => {
    await renderHarness(1)
    expect(currentPage()).toBe('1')

    await pressKey(container!.querySelector('[data-testid="outside-control"]')!, 'ArrowRight')
    expect(currentPage()).toBe('1')

    const controls = container!.querySelector('[data-testid="slides-mode-controls"]')!
    await pressKey(controls, 'ArrowRight')
    expect(currentPage()).toBe('2')

    await renderHarness(1)
    expect(currentPage()).toBe('2')

    await renderHarness(0)
    expect(currentPage()).toBe('0')
  })

  test('uses Presenter page keys only inside the focused control and supports G jump', async () => {
    await renderHarness(0)
    const controls = container!.querySelector('[data-testid="slides-mode-controls"]')!

    await pressKey(controls, ' ')
    expect(currentPage()).toBe('1')
    await pressKey(controls, 'Enter')
    expect(currentPage()).toBe('2')
    await pressKey(controls, 'Home')
    expect(currentPage()).toBe('0')
    await pressKey(controls, 'End')
    expect(currentPage()).toBe('2')

    await pressKey(controls, 'g')
    const input = container!.querySelector<HTMLInputElement>('.slidesModePageJump input')!
    expect(input).not.toBeNull()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '2')
      input.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        data: '2',
        inputType: 'insertText'
      }))
    })
    await act(async () => {
      container!.querySelector('form')?.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true })
      )
    })
    expect(currentPage()).toBe('1')
  })

  test('keeps a focused navigation button usable after a held key reaches the page boundary', async () => {
    await renderHarness(0)
    const nextButton = container!.querySelector<HTMLButtonElement>(
      '[aria-label="Next slide"]'
    )!

    nextButton.focus()
    expect(document.activeElement).toBe(nextButton)

    await pressKey(nextButton, 'ArrowRight')
    await pressKey(nextButton, 'ArrowRight', true)
    await pressKey(nextButton, 'ArrowRight', true)
    expect(currentPage()).toBe('2')

    expect(nextButton.disabled).toBe(false)
    expect(nextButton.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(nextButton)

    await pressKey(document.activeElement!, 'ArrowLeft')
    expect(currentPage()).toBe('1')
    expect(document.activeElement).toBe(nextButton)

    const previousButton = container!.querySelector<HTMLButtonElement>(
      '[aria-label="Previous slide"]'
    )!
    previousButton.focus()
    await pressKey(previousButton, 'ArrowLeft')
    await pressKey(previousButton, 'ArrowLeft', true)
    expect(currentPage()).toBe('0')
    expect(previousButton.disabled).toBe(false)
    expect(previousButton.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(previousButton)

    await pressKey(document.activeElement!, 'ArrowRight')
    expect(currentPage()).toBe('1')
    expect(document.activeElement).toBe(previousButton)
  })

  test('enters Presenter from the current page and exits only from the focused controls', async () => {
    const onEnterPresenter = vi.fn()
    const onExit = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(
        <Harness
          feedbackPageIndex={1}
          onEnterPresenter={onEnterPresenter}
          onExit={onExit}
        />
      )
    })

    const controls = container.querySelector('[data-testid="slides-mode-controls"]')!
    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[aria-label="Present from this slide"]')?.click()
    })
    expect(onEnterPresenter).toHaveBeenLastCalledWith(1)

    await pressKey(controls, 'f')
    expect(onEnterPresenter).toHaveBeenLastCalledWith(1)
    expect(onEnterPresenter).toHaveBeenCalledTimes(2)

    await pressKey(container.querySelector('[data-testid="outside-control"]')!, 'Escape')
    expect(onExit).not.toHaveBeenCalled()
    await pressKey(controls, 'Escape')
    expect(onExit).toHaveBeenCalledOnce()
  })
})

async function renderHarness(feedbackPageIndex: number | null): Promise<void> {
  if (!container) {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  }
  await act(async () => {
    root?.render(<Harness feedbackPageIndex={feedbackPageIndex} />)
  })
}

function Harness({
  feedbackPageIndex,
  onEnterPresenter,
  onExit
}: {
  feedbackPageIndex: number | null
  onEnterPresenter?: (pageOrdinal: number) => void
  onExit?: () => void
}) {
  const controller = useSlidesModeController({
    enabled: true,
    pages,
    feedbackPageIndex
  })
  return (
    <div>
      <button data-testid="outside-control" type="button">Outside</button>
      <output data-testid="current-page">{controller.currentPage?.pageIndex}</output>
      <SlidesModeControls
        controller={controller}
        presenterAvailable={Boolean(onEnterPresenter)}
        onEnterPresenter={onEnterPresenter}
        onExit={onExit}
      />
    </div>
  )
}

async function pressKey(target: Element, key: string, repeat = false): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key, repeat }))
  })
}

function currentPage(): string | null {
  return container!.querySelector('[data-testid="current-page"]')?.textContent ?? null
}
