import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import type { WorkspaceOpenRequest } from '@tylina/editor-host/workspace-navigation'
import type {
  ApplicationLifecycleApi,
  CanonicalWorkspaceSnapshot,
  WorkspaceOpenLoader,
  WorkspaceOpenHandler
} from '@tylina/editor-host/application-lifecycle'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { conflictingPaths } from './workspace/model'
import { createEvent } from './events'

export function createBrowserLifecycle(onError: (error: Error) => void) {
  let readWorkspace: (() => CanonicalWorkspaceSnapshot | null) | null = null
  let canChangeWorkspace: (() => boolean) | null = null
  let openWorkspace: WorkspaceOpenHandler | null = null
  let cancelWorkspaceOpen: (() => void) | null = null
  let prepare: (() => Promise<boolean>) | null = null
  let save: (() => Promise<boolean>) | null = null
  let current: PersistedWorkspaceRecord | null = null
  let currentSourceRevision = 0
  const saved = new Map<string, PersistedWorkspaceRecord>()
  const open = createEvent<string>()
  const pendingPaths: string[] = []
  let ready = false
  let disposed = false
  const pendingOpens = new Set<() => void>()
  const change = createEvent()
  const workspaceChange = createEvent<PersistedWorkspaceRecord>()
  const canonicalState = (): CanonicalWorkspaceSnapshot | null => readWorkspace
    ? readWorkspace()
    : current
      ? { workspace: current, sourceRevision: currentSourceRevision }
      : null
  const canonical = () => canonicalState()?.workspace ?? null
  const pending = () => {
    const workspace = canonical()
    return workspace !== null && (!saved.has(workspace.rootPath) ||
      conflictingPaths(workspace, saved.get(workspace.rootPath)!).length > 0 ||
      JSON.stringify(workspace.folders ?? []) !== JSON.stringify(saved.get(workspace.rootPath)?.folders ?? []))
  }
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
    onReadWorkspace(handler) { readWorkspace = handler; return () => { if (readWorkspace === handler) readWorkspace = null } },
    onCanChangeWorkspace(handler) { canChangeWorkspace = handler; return () => { if (canChangeWorkspace === handler) canChangeWorkspace = null } },
    onOpenWorkspace(handler) { openWorkspace = handler; return () => { if (openWorkspace === handler) openWorkspace = null } },
    onCancelWorkspaceOpen(handler) { cancelWorkspaceOpen = handler; return () => { if (cancelWorkspaceOpen === handler) cancelWorkspaceOpen = null } },
    onSave(handler) { save = handler; return () => { if (save === handler) save = null } },
    onBeforeClose(handler) { prepare = handler; return () => { if (prepare === handler) prepare = null } },
    onOpenTypstPath: open.subscribe,
    readyForOpenTypstPaths() {
      const changed = !ready
      ready = true; pendingPaths.splice(0).forEach((path) => open.emit(path))
      if (changed) change.emit()
    },
    updateWorkspaceState(workspace, sourceRevision) {
      if (!Number.isSafeInteger(sourceRevision) || sourceRevision < 0) {
        throw new Error('The canonical workspace source revision is invalid')
      }
      current = workspace
      currentSourceRevision = sourceRevision
      change.emit()
      workspaceChange.emit(workspace)
    }
  }
  return { api, flush, canChangeWorkspace: () => canChangeWorkspace?.() ?? false, hasPendingChanges: pending, subscribe: change.subscribe,
    subscribeWorkspace: workspaceChange.subscribe,
    async save() {
      try { return await save?.() ?? false }
      catch (error) { onError(error instanceof Error ? error : new Error(String(error))); return false }
    },
    isReady: () => ready && current !== null,
    sourceIdentity: () => {
      const snapshot = canonicalState()
      return snapshot === null
        ? null
        : { rootPath: snapshot.workspace.rootPath, sourceRevision: snapshot.sourceRevision }
    },
    location: () => { const workspace = canonical(); return workspace === null ? null : { rootPath: workspace.rootPath, mainFilePath: workspace.mainFilePath, activeSourceFilePath: workspace.activeSourceFilePath } },
    identity: () => { const workspace = canonical(); return workspace === null ? null : { rootPath: workspace.rootPath, mainFilePath: workspace.mainFilePath } },
    async openWorkspace(request: WorkspaceOpenRequest, signal?: AbortSignal, load?: WorkspaceOpenLoader) {
      if (disposed) throw new Error('The editor was closed')
      if (!ready || !openWorkspace) throw new Error('The editor is still opening')
      signal?.throwIfAborted()
      const cancel = () => cancelWorkspaceOpen?.()
      signal?.addEventListener('abort', cancel, { once: true })
      let opened: boolean
      try { opened = await openWorkspace(request, load) }
      finally { signal?.removeEventListener('abort', cancel) }
      if (!opened) return false
      if (disposed) throw new Error('The editor was closed')
      const path = (value: string | null | undefined) => value == null ? value : createWorkspacePathChild({ rootPath: request.entry.rootPath, relativePath: value })
      const main = path(request.main), file = path(request.file)
      const matches = () => current?.rootPath === request.entry.rootPath &&
        (main === undefined || current.mainFilePath === main) && (file === undefined || current.activeSourceFilePath === file)
      if (!matches()) await new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => { clearTimeout(timeout); stop(); pendingOpens.delete(cancel); if (error) reject(error); else resolve() }
        const cancel = () => finish(new Error('The editor was closed'))
        const timeout = setTimeout(() => finish(new Error('The editor did not finish opening this workspace')), 10_000)
        const stop = change.subscribe(() => { if (matches()) finish() })
        pendingOpens.add(cancel)
      })
      return true
    },
    openPath(path: string) { if (ready) open.emit(path); else pendingPaths.push(path) },
    snapshot: () => { const workspace = canonical(); return workspace === null ? null : structuredClone(workspace) },
    acceptSaved(workspace: PersistedWorkspaceRecord) {
      saved.set(workspace.rootPath, workspace)
      while (saved.size > 2) saved.delete(saved.keys().next().value!)
      change.emit()
    },
    dispose() { disposed = true; readWorkspace = null; canChangeWorkspace = null; cancelWorkspaceOpen?.(); cancelWorkspaceOpen = null; pendingOpens.forEach((cancel) => cancel()); pendingPaths.length = 0; window.removeEventListener('beforeunload', beforeUnload); document.removeEventListener('visibilitychange', visibility); open.clear(); change.clear(); workspaceChange.clear(); saved.clear(); openWorkspace = null; prepare = null; save = null; current = null; currentSourceRevision = 0 }
  }
}
