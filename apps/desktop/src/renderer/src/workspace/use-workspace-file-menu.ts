import { useEffect } from 'react'

import type { TylinaApi } from '../../../shared/document-intelligence'
import type { PersistedRecentEntry } from '../../../shared/workspace-persistence'

export function useWorkspaceFileMenu({
  applicationMenu,
  canSave,
  recentEntries,
  onNewDraft,
  onOpenWorkspaceItem,
  onOpenRecentEntry,
  onSave,
  onSaveAs
}: {
  applicationMenu: TylinaApi['applicationMenu'] | undefined
  canSave: boolean
  recentEntries: PersistedRecentEntry[]
  onNewDraft(): void
  onOpenWorkspaceItem(): void
  onOpenRecentEntry(entry: PersistedRecentEntry): void
  onSave(): void
  onSaveAs(): void
}): void {
  useEffect(() => {
    if (!applicationMenu) return
    const disposers = [
      applicationMenu.onNewDraft(onNewDraft),
      applicationMenu.onOpenWorkspaceItem(onOpenWorkspaceItem),
      applicationMenu.onOpenRecentEntry(onOpenRecentEntry),
      applicationMenu.onSaveWorkspace(onSave),
      applicationMenu.onSaveWorkspaceAs(onSaveAs)
    ]
    return () => disposers.forEach((dispose) => dispose())
  }, [
    applicationMenu,
    onNewDraft,
    onOpenWorkspaceItem,
    onOpenRecentEntry,
    onSave,
    onSaveAs
  ])

  useEffect(() => {
    applicationMenu?.updateFileState({ canSave, recentEntries })
  }, [applicationMenu, canSave, recentEntries])
}
