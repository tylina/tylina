// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { WorkspaceSidebarResizeHandle } from '../../../../../packages/editor/src/workspace/sidebar-resize-handle'
import { WORKSPACE_SIDEBAR_WIDTH_STORAGE_KEY } from '../../../../../packages/editor/src/workspace/sidebar-layout'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeEach(() => {
  window.localStorage.clear()
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 })
})

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('WorkspaceSidebarResizeHandle', () => {
  test('restores, keyboard-resizes, and persists the app grid width', async () => {
    window.localStorage.setItem(WORKSPACE_SIDEBAR_WIDTH_STORAGE_KEY, '340')
    const app = await renderHandle()
    const handle = app.querySelector<HTMLElement>('[role="separator"]')!

    expect(app.style.getPropertyValue('--workspace-sidebar-width')).toBe('340px')
    expect(handle.getAttribute('aria-valuenow')).toBe('340')

    await pressKey(handle, 'ArrowRight')
    expect(app.style.getPropertyValue('--workspace-sidebar-width')).toBe('350px')
    expect(window.localStorage.getItem(WORKSPACE_SIDEBAR_WIDTH_STORAGE_KEY)).toBe('350')

    await pressKey(handle, 'End')
    expect(app.style.getPropertyValue('--workspace-sidebar-width')).toBe('480px')
  })

  test('uses pointer capture and the app-relative pointer position', async () => {
    const app = await renderHandle()
    vi.spyOn(app, 'getBoundingClientRect').mockReturnValue({
      bottom: 700,
      height: 700,
      left: 50,
      right: 1050,
      top: 0,
      width: 1000,
      x: 50,
      y: 0,
      toJSON: () => ({})
    })
    const handle = app.querySelector<HTMLElement>('[role="separator"]')!
    handle.setPointerCapture = vi.fn()
    handle.hasPointerCapture = vi.fn(() => true)
    handle.releasePointerCapture = vi.fn()

    await act(async () => {
      handle.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 410,
        pointerId: 4
      }))
    })
    expect(handle.setPointerCapture).toHaveBeenCalledWith(4)
    expect(app.style.getPropertyValue('--workspace-sidebar-width')).toBe('360px')

    await act(async () => {
      handle.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true,
        pointerId: 4
      }))
    })
    expect(handle.releasePointerCapture).toHaveBeenCalledWith(4)
  })
})

async function renderHandle(): Promise<HTMLElement> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(
      <main className="app">
        <aside><WorkspaceSidebarResizeHandle /></aside>
      </main>
    )
  })
  return container.querySelector<HTMLElement>('.app')!
}

async function pressKey(target: Element, key: string): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key }))
  })
}
