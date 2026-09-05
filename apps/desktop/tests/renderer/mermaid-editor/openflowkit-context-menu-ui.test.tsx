// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { OpenFlowKitContextMenu } from
  '../../../../../packages/editor/src/mermaid-editor/openflowkit/context-menu'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let unmount: (() => void) | null = null

afterEach(() => {
  act(() => unmount?.())
  unmount = null
  document.body.replaceChildren()
})

describe('OpenFlowKit context menu UI', () => {
  it('offers node management actions and consumes Escape before the editor modal', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    unmount = () => root.unmount()
    const onClose = vi.fn()
    const onAction = vi.fn()
    const escapedToWindow = vi.fn()
    window.addEventListener('keydown', escapedToWindow)

    act(() => root.render(
      <OpenFlowKitContextMenu
        state={{ type: 'node', x: 50, y: 50, nodeId: 'A' }}
        canPaste={false}
        canAddConnected
        canGroup={false}
        pinned={false}
        onAction={onAction}
        onClose={onClose}
      />
    ))

    const menu = container.querySelector<HTMLElement>('[role="menu"]')!
    expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(8)
    expect(document.activeElement).toBe(menu.querySelector('[role="menuitem"]'))

    act(() => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true
    })))
    expect(onClose).toHaveBeenCalledOnce()
    expect(escapedToWindow).not.toHaveBeenCalled()
    window.removeEventListener('keydown', escapedToWindow)
  })
})
