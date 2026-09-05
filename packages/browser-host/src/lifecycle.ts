import type { ApplicationLifecycleApi } from '@tylina/editor-host/application-lifecycle'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { conflictingPaths } from './workspace/model'
import { createEvent } from './events'

export function createBrowserLifecycle(onError: (error: Error) => void) {
  let prepare: (() => Promise<boolean>) | null = null
  let save: (() => Promise<boolean>) | null = null
  let current: PersistedWorkspaceRecord | null = null
  const saved = new Map<string, PersistedWorkspaceRecord>()
  const open = createEvent<string>()
  const pendingPaths: string[] = []
  let ready = false
  const change = createEvent()
  const workspaceChange = createEvent<PersistedWorkspaceRecord>()
  const pending = () => current !== null && (!saved.has(current.rootPath) ||
    conflictingPaths(current, saved.get(current.rootPath)!).length > 0 ||
    JSON.stringify(current.folders ?? []) !== JSON.stringify(saved.get(current.rootPath)?.folders ?? []))
  const flush = async () => {
    try { return await prepare?.() ?? !pending() }
    catch (error) { onError(error instanceof Error ? error : new Error(String(error))); return false }
  }
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (!pending()) return
    event.preventDefault()
    event.returnValue = ''
    void flush()
  }
  const visibility = () => { if (document.visibilityState === 'hidden' && pending()) void flush() }
  window.addEventListener('beforeunload', beforeUnload)
  document.addEventListener('visibilitychange', visibility)
  const api: ApplicationLifecycleApi = {
    onSave(handler) { save = handler; return () => { if (save === handler) save = null } },
    onBeforeClose(handler) { prepare = handler; return () => { if (prepare === handler) prepare = null } },
    onOpenTypstPath: open.subscribe,
    readyForOpenTypstPaths() {
      const changed = !ready
      ready = true; pendingPaths.splice(0).forEach((path) => open.emit(path))
      if (changed) change.emit()
    },
    updateWorkspaceState(workspace) { current = workspace; change.emit(); workspaceChange.emit(workspace) }
  }
  return { api, flush, hasPendingChanges: pending, subscribe: change.subscribe,
    subscribeWorkspace: workspaceChange.subscribe,
    async save() {
      try { return await save?.() ?? false }
      catch (error) { onError(error instanceof Error ? error : new Error(String(error))); return false }
    },
    isReady: () => ready && current !== null,
    identity: () => current === null ? null : { rootPath: current.rootPath, mainFilePath: current.mainFilePath },
    openPath(path: string) { if (ready) open.emit(path); else pendingPaths.push(path) },
    snapshot: () => current === null ? null : structuredClone(current),
    acceptSaved(workspace: PersistedWorkspaceRecord) {
      saved.set(workspace.rootPath, workspace)
      while (saved.size > 2) saved.delete(saved.keys().next().value!)
      change.emit()
    },
    dispose() { window.removeEventListener('beforeunload', beforeUnload); document.removeEventListener('visibilitychange', visibility); open.clear(); change.clear(); workspaceChange.clear(); saved.clear(); prepare = null; save = null; current = null }
  }
}
