// @vitest-environment happy-dom

import { act, type JSX } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  SLIDES_MODE_SUGGESTION_DURATION_MS,
  SlidesModeSuggestionNotice,
  useSlidesModeSuggestion
} from '../../../../../packages/editor/src/workspace/slides-mode-suggestion'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

type HarnessOptions = Parameters<typeof useSlidesModeSuggestion>[0]

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  vi.useRealTimers()
  act(() => root?.unmount())
  document.body.replaceChildren()
  window.localStorage.clear()
  root = null
})

describe('Slides Mode suggestion', () => {
  test('suggests a successful landscape document and switches on confirmation', () => {
    const onEnable = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    renderHarness({
      compileStatus: 'success',
      eligible: true,
      isSlidesModeEnabled: false,
      onEnable,
      pages: [{ pageSize: { width: 160, height: 90 } }],
      sessionKey: 'workspace-a\0main.typ'
    })

    expect(container.querySelector('[data-slides-mode-suggestion]')).toBeTruthy()
    click(container, '[data-slides-mode-suggestion-action="switch"]')
    expect(onEnable).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-slides-mode-suggestion]')).toBeNull()
  })

  test('does not repeat for ordinary recompiles while the document remains landscape', () => {
    vi.useFakeTimers()
    const options: HarnessOptions = {
      compileStatus: 'success',
      eligible: true,
      isSlidesModeEnabled: false,
      onEnable: vi.fn(),
      pages: [{ pageSize: { width: 160, height: 90 } }],
      sessionKey: 'workspace-a\0main.typ'
    }
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    renderHarness(options)
    expect(container.querySelector('[data-slides-mode-suggestion]')).toBeTruthy()
    act(() => vi.advanceTimersByTime(SLIDES_MODE_SUGGESTION_DURATION_MS))
    expect(container.querySelector('[data-slides-mode-suggestion]')).toBeNull()

    renderHarness({ ...options, compileStatus: 'compiling' })
    renderHarness({
      ...options,
      pages: [{ pageSize: { width: 192, height: 108 } }]
    })
    expect(container.querySelector('[data-slides-mode-suggestion]')).toBeNull()

    renderHarness({
      ...options,
      pages: [{ pageSize: { width: 90, height: 160 } }]
    })
    renderHarness({
      ...options,
      pages: [{ pageSize: { width: 160, height: 90 } }]
    })
    expect(container.querySelector('[data-slides-mode-suggestion]')).toBeTruthy()
  })

  test('persists never suggest and suppresses later workspace sessions', () => {
    const options: HarnessOptions = {
      compileStatus: 'success',
      eligible: true,
      isSlidesModeEnabled: false,
      onEnable: vi.fn(),
      pages: [{ pageSize: { width: 160, height: 90 } }],
      sessionKey: 'workspace-a\0main.typ'
    }
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    renderHarness(options)
    click(container, '[data-slides-mode-suggestion-action="never"]')
    expect(container.querySelector('[data-slides-mode-suggestion]')).toBeNull()
    expect(window.localStorage.getItem('tylina.slidesModeSuggestionDisabled'))
      .toBe('true')

    act(() => root?.unmount())
    root = createRoot(container)
    renderHarness({ ...options, sessionKey: 'workspace-b\0slides.typ' })
    expect(container.querySelector('[data-slides-mode-suggestion]')).toBeNull()
  })

  test('suggests landscape again after opening another workspace session', () => {
    vi.useFakeTimers()
    const options: HarnessOptions = {
      compileStatus: 'success',
      eligible: true,
      isSlidesModeEnabled: false,
      onEnable: vi.fn(),
      pages: [{ pageSize: { width: 160, height: 90 } }],
      sessionKey: 'workspace-a\0main.typ'
    }
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    renderHarness(options)
    act(() => vi.advanceTimersByTime(SLIDES_MODE_SUGGESTION_DURATION_MS))
    expect(container.querySelector('[data-slides-mode-suggestion]')).toBeNull()

    renderHarness({ ...options, sessionKey: 'workspace-b\0slides.typ' })
    expect(container.querySelector('[data-slides-mode-suggestion]')).toBeTruthy()
  })
})

function renderHarness(options: HarnessOptions): void {
  act(() => root?.render(<Harness options={options} />))
}

function Harness({ options }: { options: HarnessOptions }): JSX.Element {
  const suggestion = useSlidesModeSuggestion(options)
  return <SlidesModeSuggestionNotice suggestion={suggestion} />
}

function click(container: HTMLElement, selector: string): void {
  const element = container.querySelector<HTMLElement>(selector)
  if (!element) throw new Error(`Missing element: ${selector}`)
  act(() => element.click())
}
