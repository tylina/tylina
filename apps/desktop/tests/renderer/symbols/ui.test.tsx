// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { SymbolPalettePopover } from '../../../../../packages/editor/src/symbols/ui'
import type { TypstSymbol } from '../../../../../packages/editor/src/symbols/model'
import { isSourceLensOwnedFocusTarget } from '../../../../../packages/editor/src/source-lens/owned-focus'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => {
    for (const unmount of mountedRoots.splice(0)) {
      unmount()
    }
  })
})

describe('SymbolPalettePopover', () => {
  test('loads, filters, categorizes, and inserts Tinymist symbols', async () => {
    const symbols: TypstSymbol[] = [
      {
        id: 'sym.alpha',
        category: 'greek',
        value: 'α',
        glyph: '<svg viewBox="0 0 10 10"><path d="M 1 1 L 9 9" /></svg>'
      },
      { id: 'sym.integral', category: 'calculus', value: '∫' }
    ]
    const loadSymbols = vi.fn(async () => symbols)
    const onInsert = vi.fn(async () => undefined)
    const onClose = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <SymbolPalettePopover
          isOpen
          sourceLensOwned
          loadSymbols={loadSymbols}
          onClose={onClose}
          onInsert={onInsert}
        />
      )
    })

    expect(loadSymbols).toHaveBeenCalledOnce()
    expect(container.querySelector('.symbolPaletteBackdrop')).toBeNull()
    expect(
      container.querySelector('[data-testid="symbol-palette"]')
        ?.getAttribute('data-source-lens-owned')
    ).toBe('true')
    expect(container.querySelector('[aria-modal="true"]')).toBeNull()
    expect(
      container.querySelector('[data-testid="symbol-palette"]')?.getAttribute('data-placement')
    ).toBe('below')
    act(() => {
      container.querySelector('.symbolPaletteBody')?.dispatchEvent(
        new Event('pointerdown', { bubbles: true })
      )
    })
    expect(isSourceLensOwnedFocusTarget(null)).toBe(true)
    expect(container.textContent).toContain('Greek')
    expect(container.textContent).toContain('alpha')
    expect(container.textContent).toContain('integral')
    expect(container.querySelector('.symbolCellGlyphSvg svg path')).not.toBeNull()
    expect(
      container.querySelector('[aria-label="Symbol categories"]')
        ?.getAttribute('data-orientation')
    ).toBe('vertical')

    await act(async () => {
      ;(container.querySelector('[data-symbol-category="calculus"]') as HTMLButtonElement).click()
    })
    expect(container.textContent).not.toContain('alpha')
    expect(container.textContent).toContain('integral')

    await act(async () => {
      ;(container.querySelector('[title="Insert sym.integral"]') as HTMLButtonElement).click()
    })
    expect(onInsert).toHaveBeenCalledWith(symbols[1])
    expect(onClose).not.toHaveBeenCalled()

    await act(async () => {
      ;(container.querySelector('[title="Insert sym.integral"]') as HTMLButtonElement).click()
    })
    expect(onInsert).toHaveBeenCalledTimes(2)
    expect(onClose).not.toHaveBeenCalled()

    await act(async () => {
      container.querySelector('input')?.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          key: 'Escape'
        })
      )
    })
    expect(onClose).toHaveBeenCalledOnce()
  })

  test('guards a pending insertion without disabling and rerendering every symbol cell', async () => {
    const symbols: TypstSymbol[] = [
      { id: 'sym.alpha', category: 'greek', value: 'α' },
      { id: 'sym.beta', category: 'greek', value: 'β' }
    ]
    let resolveInsertion = (): void => undefined
    const onInsert = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveInsertion = resolve
        })
    )
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <SymbolPalettePopover
          isOpen
          loadSymbols={async () => symbols}
          onClose={() => undefined}
          onInsert={onInsert}
        />
      )
    })

    const alpha = container.querySelector<HTMLButtonElement>('[title="Insert sym.alpha"]')
    const beta = container.querySelector<HTMLButtonElement>('[title="Insert sym.beta"]')
    act(() => {
      alpha?.click()
      beta?.click()
    })

    expect(onInsert).toHaveBeenCalledOnce()
    expect(alpha?.disabled).toBe(false)
    expect(beta?.disabled).toBe(false)

    await act(async () => resolveInsertion())
    act(() => beta?.click())
    expect(onInsert).toHaveBeenCalledTimes(2)
    await act(async () => resolveInsertion())
  })
})
