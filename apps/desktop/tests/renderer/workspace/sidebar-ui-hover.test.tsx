// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, test, vi } from 'vitest'

import { WorkspaceSidebar } from '../../../../../packages/editor/src/workspace/sidebar-ui'
import type { WorkspaceSidebarModel } from '../../../../../packages/editor/src/workspace/ui-model'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

describe('WorkspaceSidebar proximity controls', () => {
  test('reveals the bottom tool dock when the pointer approaches it', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const model: WorkspaceSidebarModel = {
      isCollapsed: false,
      recentEntries: [],
      workspaces: []
    }

    act(() => {
      root.render(
        <WorkspaceSidebar
          model={model}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
        />
      )
    })

    const sidebar = container.querySelector<HTMLElement>('[data-testid="workspace-sidebar"]')!
    vi.spyOn(sidebar, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      right: 280,
      bottom: 600,
      left: 0,
      width: 280,
      height: 600,
      toJSON: () => ({})
    })

    expect(sidebar.getAttribute('data-tool-dock-revealed')).toBe('false')
    act(() => {
      sidebar.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        clientX: 140,
        clientY: 500
      }))
    })
    expect(sidebar.getAttribute('data-tool-dock-revealed')).toBe('false')

    act(() => {
      sidebar.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        clientX: 140,
        clientY: 516
      }))
    })
    expect(sidebar.getAttribute('data-tool-dock-revealed')).toBe('true')

    act(() => root.unmount())
    container.remove()
  })
})
