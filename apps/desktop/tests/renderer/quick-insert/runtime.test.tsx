// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { QuickInsertRuntime } from '../../../src/renderer/src/quick-insert/runtime'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => document.body.replaceChildren())

describe('quick insert runtime', () => {
  test('opens from the desktop command and dispatches filtered choices to existing owners', async () => {
    let show = (): void => undefined
    const stop = vi.fn()
    const onInsertMarkup = vi.fn()
    const openMath = vi.fn()
    const openSymbols = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)

    await act(async () => root.render(
      <QuickInsertRuntime
        api={{
          onShowQuickInsert(handler) {
            show = handler
            return stop
          }
        }}
        visualTools={{
          math: { open: openMath },
          table: { open: vi.fn() },
          checklist: { open: vi.fn() },
          mermaid: { open: vi.fn() },
          quiver: { open: vi.fn() },
          documentSetup: { open: vi.fn() }
        } as never}
        symbolPalette={{ open: openSymbols }}
        sourceLensOwned
        onInsertMarkup={onInsertMarkup}
      />
    ))

    act(() => show())
    expect(container.querySelector('.quickInsertOverlay')?.getAttribute('data-source-lens-owned'))
      .toBe('true')
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()
    let input = container.querySelector<HTMLInputElement>('.quickInsertSearch input')!
    await enterSearch(input, 'visual formula')
    expect(container.querySelectorAll('[role="option"]')).toHaveLength(1)
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(openMath).toHaveBeenCalledOnce()
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    act(() => show())
    input = container.querySelector<HTMLInputElement>('.quickInsertSearch input')!
    await enterSearch(input, 'heading 2')
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(onInsertMarkup).toHaveBeenCalledWith('heading-2')

    act(() => show())
    input = container.querySelector<HTMLInputElement>('.quickInsertSearch input')!
    await enterSearch(input, 'symbol picker')
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(openSymbols).toHaveBeenCalledOnce()

    act(() => root.unmount())
    expect(stop).toHaveBeenCalledOnce()
  })

  test('wraps keyboard navigation and closes on Escape', async () => {
    let show = (): void => undefined
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const button = document.createElement('button')
    document.body.prepend(button)
    button.focus()

    await act(async () => root.render(
      <QuickInsertRuntime
        api={{ onShowQuickInsert: (handler) => {
          show = handler
          return () => undefined
        } }}
        visualTools={{
          math: { open: vi.fn() }, table: { open: vi.fn() }, checklist: { open: vi.fn() },
          mermaid: { open: vi.fn() }, quiver: { open: vi.fn() }, documentSetup: { open: vi.fn() }
        } as never}
        symbolPalette={{ open: vi.fn() }}
        sourceLensOwned={false}
        onInsertMarkup={vi.fn()}
      />
    ))

    act(() => show())
    const input = container.querySelector<HTMLInputElement>('.quickInsertSearch input')!
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })))
    const options = container.querySelectorAll('[role="option"]')
    expect(options.item(options.length - 1).getAttribute('aria-selected')).toBe('true')
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(button)

    act(() => root.unmount())
  })
})

async function enterSearch(input: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
