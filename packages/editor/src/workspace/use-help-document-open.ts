import { useEffect, useRef } from 'react'

import type { HelpDocumentsApi } from '@tylina/editor-host/help-documents'
import type { PersistedWorkspaceOpenResult } from '@tylina/editor-host/workspace-persistence'

export function useHelpDocumentOpen(
  api: HelpDocumentsApi | undefined,
  isWorkspaceSessionReady: boolean,
  onOpen: (result: PersistedWorkspaceOpenResult) => void
): void {
  const isReadyRef = useRef(isWorkspaceSessionReady)
  isReadyRef.current = isWorkspaceSessionReady
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const pendingResultRef = useRef<PersistedWorkspaceOpenResult | null>(null)

  useEffect(() => api?.onOpen((result) => {
    if (isReadyRef.current) {
      onOpenRef.current(result)
    } else {
      pendingResultRef.current = result
    }
  }), [api])

  useEffect(() => {
    if (!isWorkspaceSessionReady || !pendingResultRef.current) return
    const result = pendingResultRef.current
    pendingResultRef.current = null
    onOpenRef.current(result)
  }, [isWorkspaceSessionReady])
}
