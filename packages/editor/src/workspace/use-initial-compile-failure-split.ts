import { useEffect, useRef } from 'react'

import type { CompileStatus } from '../editor/state'

export function useInitialCompileFailureSplit({
  compileStatus,
  enabled,
  sessionKey,
  onOpenSplit
}: {
  compileStatus: CompileStatus
  enabled: boolean
  sessionKey: string
  onOpenSplit(): void
}): void {
  const handledSessionKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (
      !enabled ||
      compileStatus !== 'first-render-failed' ||
      handledSessionKeyRef.current === sessionKey
    ) {
      return
    }

    handledSessionKeyRef.current = sessionKey
    onOpenSplit()
  }, [compileStatus, enabled, onOpenSplit, sessionKey])
}
