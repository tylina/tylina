// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { DocumentSelectionToolbar } from '../../../src/renderer/src/document/selection-toolbar'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('Document selection toolbar', () => {
  test('routes formatting and source editing without letting pointer input reach the page', async () => {
    const onFormat = vi.fn()
    const onOpenSourceLens = vi.fn()
    const parentPointerDown = vi.fn()
    await renderToolbar({ onFormat, onOpenSourceLens, parentPointerDown })

    const strong = container!.querySelector<HTMLButtonElement>('[data-selection-action="toggleStrong"]')!
    const source = container!.querySelector<HTMLButtonElement>('[data-testid="source-lens-button"]')!

    await click(strong)
    await click(source)

    expect(onFormat).toHaveBeenCalledWith('toggleStrong')
    expect(onOpenSourceLens).toHaveBeenCalledTimes(1)
    expect(parentPointerDown).not.toHaveBeenCalled()
  })

  test('only exposes the visual table action for a provider-confirmed table', async () => {
    const onOpenTableEditor = vi.fn()
    await renderToolbar({ onOpenTableEditor, hasSelectedTable: false })
    expect(container!.querySelector('[data-selection-action="editTable"]')).toBeNull()

    await act(async () => {
      root?.render(createToolbar({ onOpenTableEditor, hasSelectedTable: true }))
    })
    const table = container!.querySelector<HTMLButtonElement>('[data-selection-action="editTable"]')!
    await click(table)
    expect(onOpenTableEditor).toHaveBeenCalledTimes(1)
  })
})

async function renderToolbar(overrides: Partial<Parameters<typeof createToolbar>[0]> = {}): Promise<void> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root?.render(createToolbar(overrides)))
}

function createToolbar({
  onFormat = vi.fn(),
  onOpenSourceLens = vi.fn(),
  onOpenTableEditor = vi.fn(),
  hasSelectedTable = false,
  parentPointerDown = vi.fn()
}: {
  onFormat?: (command: 'toggleStrong' | 'toggleEmphasis' | 'toggleUnderline' | 'toggleRaw') => void
  onOpenSourceLens?: () => void
  onOpenTableEditor?: () => void
  hasSelectedTable?: boolean
  parentPointerDown?: () => void
} = {}) {
  return (
    <div onPointerDown={parentPointerDown}>
      <DocumentSelectionToolbar
        anchorBox={{ pageIndex: 0, x: 20, y: 30, width: 40, height: 12 }}
        pageSize={{ width: 100, height: 100 }}
        hasSelectedTable={hasSelectedTable}
        onFormat={onFormat}
        onOpenSourceLens={onOpenSourceLens}
        onOpenTableEditor={onOpenTableEditor}
      />
    </div>
  )
}

async function click(button: HTMLButtonElement): Promise<void> {
  await act(async () => {
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }))
  })
}
