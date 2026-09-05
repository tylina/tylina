// @vitest-environment happy-dom

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import { createInitialEditorState } from '../../../../../packages/editor/src/editor/state'
import { useWorkspaceViewCommands } from '../../../../../packages/editor/src/workspace/use-workspace-view-commands'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  window.localStorage.clear()
  root = null
})

describe('workspace view commands', () => {
  test('opens the sidebar and forwards every native Nodes request', () => {
    let showNodes: (() => void) | null = null
    const applicationMenu = {
      onSetSplitView: vi.fn(() => () => undefined),
      onSetSlidesMode: vi.fn(() => () => undefined),
      onSetSidebarVisible: vi.fn(() => () => undefined),
      onShowNodes: vi.fn((handler: () => void) => {
        showNodes = handler
        return () => undefined
      })
    } as unknown as TylinaApi['applicationMenu']
    let view!: ReturnType<typeof useWorkspaceViewCommands>
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    function Harness(): null {
      const [, setEditorState] = useState(() => createInitialEditorState(''))
      view = useWorkspaceViewCommands({ applicationMenu, setEditorState })
      return null
    }

    act(() => root?.render(<Harness />))
    expect(view.isWorkspaceSidebarCollapsed).toBe(true)
    expect(view.nodesOpenRequestId).toBe(0)

    act(() => view.showNodes())
    expect(view.isWorkspaceSidebarCollapsed).toBe(false)
    expect(view.nodesOpenRequestId).toBe(1)

    act(() => showNodes?.())
    expect(view.isWorkspaceSidebarCollapsed).toBe(false)
    expect(view.nodesOpenRequestId).toBe(2)

    act(() => showNodes?.())
    expect(view.nodesOpenRequestId).toBe(3)
  })

  test('toggles Slides Mode from the latest synchronous view state', () => {
    const applicationMenu = {
      onSetSplitView: vi.fn(() => () => undefined),
      onSetSlidesMode: vi.fn(() => () => undefined),
      onSetSidebarVisible: vi.fn(() => () => undefined),
      onShowNodes: vi.fn(() => () => undefined)
    } as unknown as TylinaApi['applicationMenu']
    let view!: ReturnType<typeof useWorkspaceViewCommands>
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    function Harness(): null {
      const [, setEditorState] = useState(() => createInitialEditorState(''))
      view = useWorkspaceViewCommands({ applicationMenu, setEditorState })
      return null
    }

    act(() => root?.render(<Harness />))
    expect(view.isSlidesModeEnabled).toBe(false)

    act(() => view.toggleSlidesMode())
    expect(view.isSlidesModeEnabled).toBe(true)
    expect(view.isWorkspaceSidebarCollapsed).toBe(false)

    act(() => view.toggleSlidesMode())
    expect(view.isSlidesModeEnabled).toBe(false)
  })
})
