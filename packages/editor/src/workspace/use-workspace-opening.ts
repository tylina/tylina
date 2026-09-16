import { useEffect, useRef, useState } from 'react'
import type { ApplicationLifecycleApi } from '@tylina/editor-host/application-lifecycle'
import type { WorkspacePersistenceApi, PersistedRecentEntry, PersistedWorkspaceOpenResult } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { createDraftWorkspaceOpenResult } from './open-result'
import { createWorkspaceOpening, type WorkspaceOpeningOptions } from './workspace-opening'

export function useWorkspaceOpening(options: WorkspaceOpeningOptions & {
  persistence: WorkspacePersistenceApi | undefined
  lifecycle: ApplicationLifecycleApi | undefined
}) {
  const latest = useRef(options)
  latest.current = options
  const [opening] = useState(() => createWorkspaceOpening(() => latest.current))
  useEffect(() => () => { opening.invalidate() }, [opening])
  useEffect(() => options.lifecycle?.onOpenWorkspace?.((request, load = undefined) =>
    opening.open(load ?? (() => 'entry' in request ? latest.current.persistence?.openRecentEntry(request.entry) ?? null : null), request)
  ), [options.lifecycle, opening])
  useEffect(() => options.lifecycle?.onCancelWorkspaceOpen?.(opening.invalidate), [options.lifecycle, opening])
  useEffect(() => options.lifecycle?.onCanChangeWorkspace?.(() => latest.current.canNavigate()), [options.lifecycle])
  useEffect(() => options.lifecycle?.onReadWorkspace?.(() => ({
    workspace: latest.current.current(),
    sourceRevision: latest.current.sourceRevision()
  })), [options.lifecycle])
  const report = (error: unknown) => console.error('Open workspace failed', error)
  return {
    invalidate: opening.invalidate,
    handleOpenPreparedWorkspace(result: PersistedWorkspaceOpenResult) {
      const { workspace } = result
      const relative = (path: string | null | undefined) => path == null ? path
        : createWorkspacePathRelative({ rootPath: workspace.rootPath, path })
      void opening.open(() => result, { main: relative(workspace.mainFilePath),
        file: relative(workspace.activeSourceFilePath) }).catch(report)
    },
    async handleRequestOpenItem(kind: 'file' | 'workspace' = 'file'): Promise<'file' | 'workspace' | null> {
      const persistence = latest.current.persistence
      if (!persistence) return null
      let openedKind: 'file' | 'workspace' = kind
      try {
        const success = await opening.open(async () => {
          const result = await (kind === 'workspace' ? persistence.openWorkspaceFolder() : persistence.openTypstFile())
          if (result) openedKind = result.recentEntry.kind === 'workspace' ? 'workspace' : 'file'
          return result
        })
        return success ? openedKind : null
      } catch (error) { report(error); return null }
    },
    handleOpenTypstPath(path: string) {
      const location: { main?: string; file?: string } = {}
      void opening.open(async () => {
        const result = await latest.current.persistence?.openTypstPath(path)
        if (result?.workspace.mainFilePath) {
          const relative = createWorkspacePathRelative({ rootPath: result.workspace.rootPath, path: result.workspace.mainFilePath })
          if (relative) location.main = location.file = relative
        }
        return result ?? null
      }, location).catch(report)
    },
    handleCreateDraftWorkspace() {
      void opening.open(() => createDraftWorkspaceOpenResult({ source: '', now: Date.now() })).catch(report)
    },
    handleOpenRecentEntry(entry: PersistedRecentEntry) {
      void opening.open(() => latest.current.persistence?.openRecentEntry(entry) ?? null).catch(report)
    }
  }
}
