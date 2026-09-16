import type { PersistedWorkspaceOpenResult, PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { selectWorkspaceLocation, type WorkspaceOpenRequest } from '@tylina/editor-host/workspace-navigation'

export interface WorkspaceOpeningOptions {
  current(): PersistedWorkspaceRecord
  sourceRevision(): number
  currentKind(): PersistedWorkspaceOpenResult['recentEntry']['kind']
  prepare(): Promise<boolean>
  canNavigate(): boolean
  apply(result: PersistedWorkspaceOpenResult): void
  navigate(workspace: PersistedWorkspaceRecord): boolean
}

/** Last navigation wins. Loading never freezes input; saving runs against the latest document. */
export function createWorkspaceOpening(getOptions: () => WorkspaceOpeningOptions) {
  let generation = 0
  return {
    invalidate() { const request = ++generation; return () => request === generation },
    async open(
      load: () => Promise<PersistedWorkspaceOpenResult | null> | PersistedWorkspaceOpenResult | null,
      location: Pick<WorkspaceOpenRequest, 'main' | 'file'> = {}
    ): Promise<boolean> {
      const request = ++generation
      const result = await load()
      if (!result || request !== generation || !getOptions().canNavigate()) return false
      // A save can itself await I/O. Never leave edits accepted during that wait behind.
      for (let attempt = 0; attempt < 8; attempt++) {
        const before = getOptions().current()
        if (!await getOptions().prepare() || request !== generation || !getOptions().canNavigate()) return false
        if (getOptions().current() !== before) continue
        const options = getOptions()
        const kind = options.currentKind()
        const sameWorkspace = before.rootPath === result.workspace.rootPath && kind === result.recentEntry.kind &&
          (kind !== 'file' || before.mainFilePath === result.workspace.mainFilePath)
        const selected = selectWorkspaceLocation(sameWorkspace ? { ...result, workspace: { ...before,
          // Native providers may materialize an unopened file. Existing live models always win.
          files: { ...result.workspace.files, ...before.files }, resources: { ...result.workspace.resources, ...before.resources }
        } } : result, location)
        if (sameWorkspace) return options.navigate(selected.workspace)
        else options.apply(selected)
        return true
      }
      // Continuous typing keeps the current workspace open rather than losing the final keystroke.
      return false
    }
  }
}
