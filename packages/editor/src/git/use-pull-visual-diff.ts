import { useEffect, useRef, useState } from 'react'
import type { WorkspaceState } from '@tylina/document-intelligence'
import type {
  WorkspaceGitApi,
  WorkspaceGitPullPreview,
  WorkspaceGitPullSnapshot
} from '@tylina/editor-host/workspace-git'
import type { WorkspaceHistoryVisualDiffState } from '../history/use-visual-diff'
import type { WorkspaceHistoryVisualDiffProvider } from '../history/visual-diff'
import { loadGitHistoryVisualDiff } from './visual-diff'

export function useGitPullVisualDiff({
  api,
  provider,
  workspace,
  preview,
  filePath,
  enabled,
  requestRevision = 0
}: {
  api: WorkspaceGitApi
  provider: WorkspaceHistoryVisualDiffProvider | undefined
  workspace: WorkspaceState | undefined
  preview: WorkspaceGitPullPreview
  filePath: string
  enabled: boolean
  requestRevision?: number
}): WorkspaceHistoryVisualDiffState {
  const snapshotRef = useRef<{
    id: string
    value: Promise<WorkspaceGitPullSnapshot>
  } | null>(null)
  const generationRef = useRef(0)
  const [stored, setStored] = useState<{
    key: string | null
    state: WorkspaceHistoryVisualDiffState
  }>({ key: null, state: { status: 'idle' } })
  const key = enabled ? `${preview.id}\u0000${filePath}` : null

  useEffect(() => {
    const generation = ++generationRef.current
    if (!key) {
      setStored({ key: null, state: { status: 'idle' } })
      return
    }
    if (!filePath.endsWith('.typ')) {
      setStored({ key, state: { status: 'unavailable', reason: 'not-typst' } })
      return
    }
    if (!provider || !workspace) {
      setStored({ key, state: { status: 'unavailable', reason: 'provider-unavailable' } })
      return
    }
    if (!api.pullSnapshot) {
      setStored({ key, state: { status: 'unavailable', reason: 'preview-unavailable' } })
      return
    }
    if (snapshotRef.current?.id !== preview.id) {
      const holder = {
        id: preview.id,
        value: api.pullSnapshot({ id: preview.id, rootPath: preview.rootPath })
      }
      snapshotRef.current = holder
      void holder.value.catch(() => {
        if (snapshotRef.current === holder) snapshotRef.current = null
      })
    }
    setStored({ key, state: { status: 'loading' } })
    void snapshotRef.current.value.then(async ({ comparison, repositoryPathPrefix }) => {
      const relativePath = workspaceRelativePullPath(filePath, repositoryPathPrefix)
      if (!relativePath) return { status: 'unavailable' as const, reason: 'preview-unavailable' as const }
      return loadGitHistoryVisualDiff({
        provider,
        workspace,
        comparison,
        filePath: relativePath
      })
    }).then((result) => {
      if (generationRef.current !== generation) return
      setStored({
        key,
        state: result.status === 'available'
          ? { status: 'available', diff: result.diff }
          : { status: 'unavailable', reason: result.reason }
      })
    }).catch((error: unknown) => {
      if (generationRef.current !== generation) return
      console.error('Git pull visual diff failed', error)
      setStored({ key, state: { status: 'unavailable', reason: 'preview-unavailable' } })
    })
  }, [api, filePath, key, preview.id, preview.rootPath, provider, requestRevision, workspace])

  if (!key) return { status: 'idle' }
  if (stored.key === key) return stored.state
  if (!filePath.endsWith('.typ')) return { status: 'unavailable', reason: 'not-typst' }
  if (!provider || !workspace) return { status: 'unavailable', reason: 'provider-unavailable' }
  if (!api.pullSnapshot) return { status: 'unavailable', reason: 'preview-unavailable' }
  return { status: 'loading' }
}

export function workspaceRelativePullPath(
  repositoryPath: string,
  repositoryPathPrefix: string
): string | null {
  if (!repositoryPathPrefix) return repositoryPath
  const prefix = `${repositoryPathPrefix}/`
  return repositoryPath.startsWith(prefix)
    ? repositoryPath.slice(prefix.length)
    : null
}
