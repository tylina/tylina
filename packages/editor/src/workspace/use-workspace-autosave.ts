import { useEffect, useRef } from 'react'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { isWorkspaceContentDirty } from './durability-model'

/** Debounce source/resource changes, not preview renders or navigation metadata. */
export function useWorkspaceAutosave({ workspace, save, resolvePendingWorkspace }: {
  workspace: PersistedWorkspaceRecord | null
  save(workspace: PersistedWorkspaceRecord): Promise<unknown>
  resolvePendingWorkspace?(): PersistedWorkspaceRecord | null
}): void {
  const saveRef = useRef(save)
  saveRef.current = save
  const resolvePendingWorkspaceRef = useRef(resolvePendingWorkspace)
  resolvePendingWorkspaceRef.current = resolvePendingWorkspace
  const pending = useRef<{ workspace: PersistedWorkspaceRecord; timer: number } | null>(null)
  useEffect(() => {
    const previous = pending.current
    if (previous && workspace && previous.workspace.mainFilePath === workspace.mainFilePath &&
      !isWorkspaceContentDirty({ current: workspace, baseline: previous.workspace })) {
      previous.workspace = workspace
      return
    }
    if (previous) window.clearTimeout(previous.timer)
    pending.current = null
    if (!workspace) return
    const next = { workspace, timer: 0 }
    next.timer = window.setTimeout(() => {
      pending.current = null
      const resolveCurrent = resolvePendingWorkspaceRef.current
      const current = resolveCurrent ? resolveCurrent() : next.workspace
      if (current) void saveRef.current(current)
    }, 500)
    pending.current = next
  }, [workspace])
  useEffect(() => () => {
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = null
  }, [])
}
