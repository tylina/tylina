// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ExportToolModal } from '../../../src/renderer/src/export/tool-ui'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => {
    for (const unmount of mountedRoots.splice(0)) {
      unmount()
    }
  })
})

describe('ExportToolModal', () => {
  test('switches real export formats and submits configured output', async () => {
    const onChooseDestination = vi.fn(async () => ({
      kind: 'directory' as const,
      path: '/exports'
    }))
    const onExport = vi.fn(async () => ({ paths: ['/exports/page-1.png'] }))
    const container = document.createElement('div')
    document.body.append(container)

    await act(async () => {
      const root = createRoot(container)
      mountedRoots.push(() => {
        root.unmount()
        container.remove()
      })
      root.render(
        <ExportToolModal
          isOpen
          onClose={vi.fn()}
          onChooseDestination={onChooseDestination}
          onExport={onExport}
        />
      )
    })

    expect(text(container)).toContain('Export')
    expect(text(container)).toContain('PDF')

    await act(async () => {
      click(container, '[data-export-format="png"]')
    })
    expect(text(container)).toContain('Resolution')
    expect(text(container)).toContain('Merge pages')

    await act(async () => {
      click(container, '[data-export-action="destination"]')
    })
    expect(onChooseDestination).toHaveBeenCalledWith(
      expect.objectContaining({ format: 'png', ppi: 144 })
    )
    expect(text(container)).toContain('/exports')

    await act(async () => {
      click(container, '[data-export-action="run"]')
    })
    expect(onExport).toHaveBeenCalledWith(
      expect.objectContaining({ format: 'png', ppi: 144 }),
      { kind: 'directory', path: '/exports' },
      true
    )
    expect(text(container)).toContain('Exported 1 file')
  })
})

function click(container: HTMLElement, selector: string): void {
  const element = container.querySelector(selector)
  if (!(element instanceof HTMLElement)) {
    throw new Error(`Missing element: ${selector}`)
  }
  element.click()
}

function text(container: HTMLElement): string {
  return container.textContent?.replace(/\s+/gu, ' ').trim() ?? ''
}
