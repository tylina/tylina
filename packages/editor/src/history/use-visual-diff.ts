import { useEffect, useRef, useState } from 'react'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { WorkspaceHistoryVersion } from '@tylina/editor-host/workspace-history'
import {
  loadWorkspaceHistoryVisualDiff,
  type WorkspaceHistoryVisualDiff,
  type WorkspaceHistoryVisualDiffProvider,
  type WorkspaceHistoryVisualDiffUnavailableReason
} from './visual-diff'

export type WorkspaceHistoryVisualDiffState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'available'; diff: WorkspaceHistoryVisualDiff }
  | {
      status: 'unavailable'
      reason: WorkspaceHistoryVisualDiffUnavailableReason
    }

const MAX_VISUAL_DIFF_CACHE_ENTRIES = 8

export function useWorkspaceHistoryVisualDiff({
  provider,
  workspace,
  version,
  filePath
}: {
  provider: WorkspaceHistoryVisualDiffProvider | undefined
  workspace: WorkspaceState
  version: WorkspaceHistoryVersion | null
  filePath: string | null
}): WorkspaceHistoryVisualDiffState {
  const cacheRef = useRef(new Map<string, WorkspaceHistoryVisualDiffState>())
  const generationRef = useRef(0)
  const [storedState, setStoredState] = useState<{
    key: string | null
    value: WorkspaceHistoryVisualDiffState
  }>({
    key: null,
    value: { status: 'idle' }
  })
  const requestKey = version && filePath
    ? createVisualDiffCacheKey({ workspace, version, filePath })
    : null
  const immediateState = createImmediateVisualDiffState({
    provider,
    version,
    filePath
  })

  useEffect(() => {
    generationRef.current += 1
    const generation = generationRef.current
    if (!version || !filePath) {
      setStoredState({ key: null, value: { status: 'idle' } })
      return
    }
    const cacheKey = createVisualDiffCacheKey({ workspace, version, filePath })
    if (!filePath.endsWith('.typ')) {
      setStoredState({
        key: cacheKey,
        value: { status: 'unavailable', reason: 'not-typst' }
      })
      return
    }
    if (!provider) {
      setStoredState({
        key: cacheKey,
        value: { status: 'unavailable', reason: 'provider-unavailable' }
      })
      return
    }
    const cached = cacheRef.current.get(cacheKey)
    if (cached) {
      cacheRef.current.delete(cacheKey)
      cacheRef.current.set(cacheKey, cached)
      setStoredState({ key: cacheKey, value: cached })
      return
    }

    setStoredState({ key: cacheKey, value: { status: 'loading' } })
    void loadWorkspaceHistoryVisualDiff({
      provider,
      workspace,
      version,
      filePath
    }).then((result) => {
      if (generationRef.current !== generation) return
      const nextState: WorkspaceHistoryVisualDiffState = result.status === 'available'
        ? { status: 'available', diff: result.diff }
        : { status: 'unavailable', reason: result.reason }
      cacheVisualDiffState(cacheRef.current, cacheKey, nextState)
      setStoredState({ key: cacheKey, value: nextState })
    })

    return () => {
      generationRef.current += 1
    }
  }, [
    filePath,
    provider,
    version?.entry.id,
    version?.entry.contentHash,
    workspace.rootPath,
    workspace.diskRevision
  ])

  return storedState.key === requestKey ? storedState.value : immediateState
}

function createImmediateVisualDiffState({
  provider,
  version,
  filePath
}: {
  provider: WorkspaceHistoryVisualDiffProvider | undefined
  version: WorkspaceHistoryVersion | null
  filePath: string | null
}): WorkspaceHistoryVisualDiffState {
  if (!version || !filePath) return { status: 'idle' }
  if (!filePath.endsWith('.typ')) {
    return { status: 'unavailable', reason: 'not-typst' }
  }
  if (!provider) {
    return { status: 'unavailable', reason: 'provider-unavailable' }
  }
  return { status: 'loading' }
}

function createVisualDiffCacheKey({
  workspace,
  version,
  filePath
}: {
  workspace: WorkspaceState
  version: WorkspaceHistoryVersion
  filePath: string
}): string {
  return [
    workspace.rootPath,
    workspace.diskRevision ?? '',
    version.entry.contentHash,
    filePath
  ].join('\u0000')
}

function cacheVisualDiffState(
  cache: Map<string, WorkspaceHistoryVisualDiffState>,
  key: string,
  value: WorkspaceHistoryVisualDiffState
): void {
  cache.delete(key)
  cache.set(key, value)
  while (cache.size > MAX_VISUAL_DIFF_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value
    if (oldestKey === undefined) return
    cache.delete(oldestKey)
  }
}
