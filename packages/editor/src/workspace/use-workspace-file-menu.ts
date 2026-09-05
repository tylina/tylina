import { useEffect } from 'react'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { PersistedRecentEntry } from '@tylina/editor-host/workspace-persistence'

export function useWorkspaceFileMenu({
  applicationMenu,
  canSave,
  canShowHistory,
  recentEntries,
  onNewDraft,
  onOpenWorkspaceItem,
  onOpenRecentEntry,
  onSave,
  onSaveAs
}: {
  applicationMenu: TylinaApi['applicationMenu'] | undefined
  canSave: boolean
  canShowHistory: boolean
  recentEntries: PersistedRecentEntry[]
  onNewDraft(): void
  onOpenWorkspaceItem(kind: 'file' | 'workspace'): void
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
    applicationMenu?.updateFileState({ canSave, canShowHistory, recentEntries })
  }, [applicationMenu, canSave, canShowHistory, recentEntries])
}
