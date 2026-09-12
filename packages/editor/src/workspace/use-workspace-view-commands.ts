import { useEditorHost } from '../app/editor-host'
import { useCallback, useEffect, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorState } from '../editor/state'
import { setEditorMode } from '../editor/state'
import {
  createInitialWorkspaceSidebarCollapsedState,
  persistWorkspaceSidebarCollapsedState
} from '../app/preferences'

export function useWorkspaceViewCommands({
  applicationMenu,
  setEditorState
}: {
  applicationMenu: TylinaApi['applicationMenu'] | undefined
  setEditorState: Dispatch<SetStateAction<EditorState>>
}): {
  isWorkspaceSidebarCollapsed: boolean
  isSlidesModeEnabled: boolean
  nodesOpenRequestId: number
  setSlidesModeEnabled: (isEnabled: boolean) => void
  toggleSlidesMode: () => void
  setWorkspaceSidebarCollapsed: (isCollapsed: boolean) => void
  openSplitViewForRecovery: () => void
  showNodes: () => void
  toggleWorkspaceSidebar: () => void
} {
  const sourceNavigation = useEditorHost()?.sourceNavigation
  const [isWorkspaceSidebarCollapsed, setIsWorkspaceSidebarCollapsed] = useState(
    () => sourceNavigation ? true : createInitialWorkspaceSidebarCollapsedState()
  )
  const [isSlidesModeEnabled, setIsSlidesModeEnabled] = useState(false)
  const [nodesOpenRequestId, setNodesOpenRequestId] = useState(0)
  const setWorkspaceSidebarCollapsed = useCallback((isCollapsed: boolean) => {
    setIsWorkspaceSidebarCollapsed(isCollapsed)
    persistWorkspaceSidebarCollapsedState(isCollapsed)
  }, [])
  const setSlidesModeEnabled = useCallback((isEnabled: boolean) => {
    setIsSlidesModeEnabled(isEnabled)
    if (isEnabled) setWorkspaceSidebarCollapsed(false)
  }, [setWorkspaceSidebarCollapsed])
  const toggleSlidesMode = useCallback(() => {
    setIsSlidesModeEnabled((isEnabled) => !isEnabled)
  }, [])

  useEffect(() => {
    if (isSlidesModeEnabled) setWorkspaceSidebarCollapsed(false)
  }, [isSlidesModeEnabled, setWorkspaceSidebarCollapsed])
  const openSplitViewForRecovery = useCallback(() => {
    if (sourceNavigation) { sourceNavigation.open({}); return }
    setEditorState((currentState) => setEditorMode(currentState, 'split'))
  }, [setEditorState, sourceNavigation])
  const toggleWorkspaceSidebar = useCallback(() => {
    setIsWorkspaceSidebarCollapsed((isCollapsed) => {
      const nextIsCollapsed = !isCollapsed
      persistWorkspaceSidebarCollapsedState(nextIsCollapsed)
      return nextIsCollapsed
    })
  }, [])
  const showNodes = useCallback(() => {
    setWorkspaceSidebarCollapsed(false)
    setNodesOpenRequestId((requestId) => requestId + 1)
  }, [setWorkspaceSidebarCollapsed])

  useEffect(() => {
    if (!applicationMenu) return
    const disposeSplitView = applicationMenu.onSetSplitView((visible) => {
      if (visible && sourceNavigation) { sourceNavigation.open({}); return }
      setEditorState((currentState) => setEditorMode(
        currentState,
        visible ? 'split' : 'document'
      ))
    })
    const disposeSlidesMode = applicationMenu.onSetSlidesMode(setSlidesModeEnabled)
    const disposeSidebar = applicationMenu.onSetSidebarVisible((visible) => {
      setWorkspaceSidebarCollapsed(!visible)
    })
    const disposeShowNodes = applicationMenu.onShowNodes(showNodes)
    return () => {
      disposeSplitView()
      disposeSlidesMode()
      disposeSidebar()
      disposeShowNodes()
    }
  }, [sourceNavigation, applicationMenu, setEditorState, setSlidesModeEnabled, setWorkspaceSidebarCollapsed, showNodes])

  return {
    isWorkspaceSidebarCollapsed,
    isSlidesModeEnabled,
    nodesOpenRequestId,
    setSlidesModeEnabled,
    toggleSlidesMode,
    setWorkspaceSidebarCollapsed,
    openSplitViewForRecovery,
    showNodes,
    toggleWorkspaceSidebar
  }
}
