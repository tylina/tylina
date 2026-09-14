import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkspaceGitCommitSummary, WorkspaceGitCommitDetail, WorkspaceGitDiff, WorkspaceGitHistoryApi, WorkspaceGitHistoryCursor } from '@tylina/editor-host/workspace-git'

export function useGitHistory(
  api: WorkspaceGitHistoryApi,
  rootPath: string,
  initialCommit?: string | null,
  preferredFilePath?: string | null,
  selectFirstCommit = true
) {
  const [commits, setCommits] = useState<WorkspaceGitCommitSummary[]>([])
  const [cursor, setCursor] = useState<WorkspaceGitHistoryCursor | null>(null)
  const [selected, select] = useState<string | null>(initialCommit ?? null)
  const [parent, setParent] = useState(0)
  const [file, setFile] = useState<string | null>(null)
  const [detail, setDetail] = useState<WorkspaceGitCommitDetail | null>(null)
  const [diff, setDiff] = useState<WorkspaceGitDiff | null>(null)
  const [loading, setLoading] = useState(false), [reading, setReading] = useState(false)
  const [listError, setListError] = useState(''), [detailError, setDetailError] = useState('')
  const list = useRef<AbortController | null>(null)
  const load = useCallback((cursor?: WorkspaceGitHistoryCursor) => {
    list.current?.abort()
    const controller = new AbortController(); list.current = controller
    setLoading(true); setListError('')
    void api.list({ rootPath, cursor }, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setCommits((current) => [...new Map([...(cursor ? current : []), ...result.commits].map((entry) => [entry.oid, entry])).values()])
      setCursor(result.nextCursor)
      select((current) => current ?? (selectFirstCommit ? result.commits[0]?.oid ?? null : null))
    }).catch((error) => { if (!controller.signal.aborted) setListError(String(error instanceof Error ? error.message : error)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
  }, [api, rootPath, selectFirstCommit])
  useEffect(() => { setCommits([]); setCursor(null); select(initialCommit ?? null); load(); return () => list.current?.abort() }, [load])
  useEffect(() => { if (initialCommit) { select(initialCommit); setParent(0) } }, [initialCommit])
  useEffect(() => {
    setDetail(null); setDiff(null); setDetailError(''); setFile(null)
    if (!selected) { setReading(false); return }
    const controller = new AbortController(); setReading(true)
    void api.read({ rootPath, oid: selected, parent }, controller.signal).then((result) => {
      if (!controller.signal.aborted) {
        setDetail(result)
        setFile(result.changes.some((change) => change.path === preferredFilePath)
          ? preferredFilePath!
          : result.changes[0]?.path ?? null)
      }
    }).catch((error) => { if (!controller.signal.aborted) setDetailError(String(error instanceof Error ? error.message : error)) })
      .finally(() => { if (!controller.signal.aborted) setReading(false) })
    return () => controller.abort()
  }, [api, rootPath, selected, parent, preferredFilePath])
  useEffect(() => {
    setDiff(null)
    if (!detail || !file) return
    const controller = new AbortController(); setDetailError('')
    void api.diff({ rootPath, oid: detail.commit.oid, parent: Math.max(0, detail.commit.parents.indexOf(detail.parent ?? '')), path: file }, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setDiff(result) })
      .catch((error) => { if (!controller.signal.aborted) setDetailError(String(error instanceof Error ? error.message : error)) })
    return () => controller.abort()
  }, [api, rootPath, detail, file])
  return { commits, cursor, selected, parent, file, detail, diff, loading, reading, listError, detailError,
    load, select(oid: string) { select(oid); setParent(0) }, setParent, setFile }
}
