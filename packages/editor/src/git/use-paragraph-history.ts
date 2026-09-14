import { useEffect, useRef, useState } from 'react'
import type {
  WorkspaceGitCommitSummary,
  WorkspaceGitHistoryApi
} from '@tylina/editor-host/workspace-git'
import {
  traceGitParagraphHistory,
  type GitParagraphHistoryAnchor,
  type GitParagraphHistoryEntry,
  type GitParagraphHistoryProvider,
  type GitParagraphHistoryTrace
} from './paragraph-history'

export type GitParagraphHistoryState =
  | { status: 'idle'; entries: GitParagraphHistoryEntry[]; processed: number }
  | { status: 'loading'; entries: GitParagraphHistoryEntry[]; processed: number }
  | {
      status: 'ready'
      entries: GitParagraphHistoryEntry[]
      processed: number
      reachedCreation: boolean
    }
  | { status: 'error'; entries: GitParagraphHistoryEntry[]; processed: number; message: string }

export function useGitParagraphHistory({
  api,
  provider,
  rootPath,
  workspaceRootPath,
  commits,
  anchor,
  enabled
}: {
  api: WorkspaceGitHistoryApi
  provider?: GitParagraphHistoryProvider
  rootPath: string
  workspaceRootPath: string
  commits: readonly WorkspaceGitCommitSummary[]
  anchor?: GitParagraphHistoryAnchor | null
  enabled: boolean
}): GitParagraphHistoryState {
  const generationRef = useRef(0)
  const cacheRef = useRef<{
    key: string
    commits: string[]
    trace: GitParagraphHistoryTrace
  } | null>(null)
  const [state, setState] = useState<GitParagraphHistoryState>({
    status: 'idle',
    entries: [],
    processed: 0
  })
  const commitsKey = commits.map((commit) => commit.oid).join('\u0000')
  const traceKey = anchor ? [
    rootPath,
    workspaceRootPath,
    anchor.path,
    anchor.headSource,
    anchor.startOffset,
    anchor.endOffset
  ].join('\u0000') : ''

  useEffect(() => {
    const generation = ++generationRef.current
    if (!enabled || !anchor || !provider || commits.length === 0) {
      setState({ status: 'idle', entries: [], processed: 0 })
      return
    }
    const cached = cacheRef.current
    const reusable = cached?.key === traceKey && cached.commits.every(
      (oid, index) => commits[index]?.oid === oid
    ) ? cached : null
    if (reusable?.trace.complete) {
      setState({
        status: 'ready',
        entries: reusable.trace.entries,
        processed: reusable.trace.processed,
        reachedCreation: true
      })
      return
    }
    const resume = reusable?.trace.continuation
      ? {
          ...reusable.trace.continuation,
          entries: reusable.trace.entries,
          processed: reusable.trace.processed
        }
      : undefined
    const remaining = commits.slice(resume?.processed ?? 0)
    if (remaining.length === 0) {
      setState({
        status: 'ready',
        entries: reusable?.trace.entries ?? [],
        processed: reusable?.trace.processed ?? 0,
        reachedCreation: false
      })
      return
    }
    const controller = new AbortController()
    setState({
      status: 'loading',
      entries: resume?.entries ?? [],
      processed: resume?.processed ?? 0
    })
    void traceGitParagraphHistory({
      api,
      provider,
      rootPath,
      workspaceRootPath,
      commits: remaining,
      anchor,
      resume,
      signal: controller.signal,
      onProgress(trace) {
        if (generationRef.current !== generation || controller.signal.aborted) return
        cacheRef.current = {
          key: traceKey,
          commits: commits.slice(0, trace.processed).map((commit) => commit.oid),
          trace
        }
        setState({
          status: 'loading',
          entries: trace.entries,
          processed: trace.processed
        })
      }
    }).then((trace) => {
      if (generationRef.current !== generation || controller.signal.aborted) return
      cacheRef.current = {
        key: traceKey,
        commits: commits.slice(0, trace.processed).map((commit) => commit.oid),
        trace
      }
      setState({
        status: 'ready',
        entries: trace.entries,
        processed: trace.processed,
        reachedCreation: trace.complete
      })
    }).catch((error: unknown) => {
      if (generationRef.current !== generation || controller.signal.aborted) return
      setState((current) => ({
        status: 'error',
        entries: current.entries,
        processed: current.processed,
        message: error instanceof Error ? error.message : String(error)
      }))
    })
    return () => controller.abort()
  }, [api, commitsKey, enabled, provider, rootPath, traceKey, workspaceRootPath])

  return state
}
