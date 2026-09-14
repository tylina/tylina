import { useEffect, useRef, useState } from 'react'
import type { WorkspaceState } from '@tylina/document-intelligence'
import type {
  WorkspaceGitCommitDetail,
  WorkspaceGitHistoryApi,
  WorkspaceGitSnapshotComparison
} from '@tylina/editor-host/workspace-git'
import type { WorkspaceHistoryVisualDiffState } from '../history/use-visual-diff'
import type { WorkspaceHistoryVisualDiffProvider } from '../history/visual-diff'
import { loadGitHistoryVisualDiff } from './visual-diff'

const MAX_GIT_VISUAL_DIFF_CACHE_ENTRIES = 8

export function useGitHistoryVisualDiff({
  api,
  provider,
  rootPath,
  workspace,
  detail,
  filePath,
  enabled = true,
  requestRevision = 0
}: {
  api: WorkspaceGitHistoryApi
  provider: WorkspaceHistoryVisualDiffProvider | undefined
  rootPath: string
  workspace: WorkspaceState
  detail: WorkspaceGitCommitDetail | null
  filePath: string | null
  enabled?: boolean
  requestRevision?: number
}): WorkspaceHistoryVisualDiffState {
  const cacheRef = useRef(new Map<string, WorkspaceHistoryVisualDiffState>())
  const snapshotRef = useRef<{
    key: string
    value: Promise<WorkspaceGitSnapshotComparison>
    controller: AbortController
  } | null>(null)
  const generationRef = useRef(0)
  const [stored, setStored] = useState<{
    key: string | null
    state: WorkspaceHistoryVisualDiffState
  }>({ key: null, state: { status: 'idle' } })
  const parent = detail
    ? Math.max(0, detail.commit.parents.indexOf(detail.parent ?? ''))
    : 0
  const snapshotKey = detail
    ? [rootPath, detail.commit.oid, parent].join('\u0000')
    : null
  const compilerKey = [
    workspace.mainFilePath,
    JSON.stringify(workspace.experimentalFeatures ?? [])
  ].join('\u0000')
  const key = detail && filePath
    ? [rootPath, detail.commit.oid, parent, filePath, compilerKey].join('\u0000')
    : null

  useEffect(() => () => {
    if (!snapshotKey || snapshotRef.current?.key !== snapshotKey) return
    snapshotRef.current.controller.abort()
    snapshotRef.current = null
  }, [api, snapshotKey])

  useEffect(() => {
    cacheRef.current.clear()
  }, [provider])

  useEffect(() => {
    const generation = ++generationRef.current
    if (!enabled || !detail || !filePath) {
      setStored({ key: null, state: { status: 'idle' } })
      return
    }
    if (!filePath.endsWith('.typ')) {
      setStored({ key, state: { status: 'unavailable', reason: 'not-typst' } })
      return
    }
    if (!provider) {
      setStored({ key, state: { status: 'unavailable', reason: 'provider-unavailable' } })
      return
    }
    const cached = cacheRef.current.get(key!)
    if (cached) {
      cacheRef.current.delete(key!)
      cacheRef.current.set(key!, cached)
      setStored({ key, state: cached })
      return
    }
    setStored({ key, state: { status: 'loading' } })
    if (snapshotRef.current?.key !== snapshotKey) {
      snapshotRef.current?.controller.abort()
      const controller = new AbortController()
      const holder = {
        key: snapshotKey!,
        value: api.snapshot({
          rootPath,
          oid: detail.commit.oid,
          parent
        }, controller.signal),
        controller
      }
      snapshotRef.current = holder
      void holder.value.catch(() => {
        if (snapshotRef.current === holder) snapshotRef.current = null
      })
    }
    void snapshotRef.current.value.then((comparison) => loadGitHistoryVisualDiff({
      provider,
      workspace,
      comparison,
      filePath
    })).then((result) => {
      if (generationRef.current !== generation) return
      const state: WorkspaceHistoryVisualDiffState = result.status === 'available'
        ? { status: 'available', diff: result.diff }
        : { status: 'unavailable', reason: result.reason }
      if (result.status === 'available' || result.reason !== 'preview-unavailable') {
        cacheRef.current.delete(key!)
        cacheRef.current.set(key!, state)
        while (cacheRef.current.size > MAX_GIT_VISUAL_DIFF_CACHE_ENTRIES) {
          cacheRef.current.delete(cacheRef.current.keys().next().value!)
        }
      }
      setStored({ key, state })
    }).catch((error: unknown) => {
      if (generationRef.current !== generation) return
      console.error('Git History visual diff failed', error)
      const state: WorkspaceHistoryVisualDiffState = {
        status: 'unavailable',
        reason: 'preview-unavailable'
      }
      setStored({ key, state })
    })
  }, [api, compilerKey, detail?.commit.oid, detail?.parent, enabled, filePath, key,
    provider, requestRevision, rootPath, snapshotKey])

  if (!enabled || !key) return { status: 'idle' }
  if (stored.key === key) return stored.state
  if (!filePath?.endsWith('.typ')) return { status: 'unavailable', reason: 'not-typst' }
  if (!provider) return { status: 'unavailable', reason: 'provider-unavailable' }
  return { status: 'loading' }
}
