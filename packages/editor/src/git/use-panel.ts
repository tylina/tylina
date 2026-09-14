import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkspaceGitApi, WorkspaceGitStatus } from '@tylina/editor-host/workspace-git'

export function useGitPanel(api: WorkspaceGitApi, rootPath: string) {
  const [status, setStatus] = useState<WorkspaceGitStatus | null>(null)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [cancellable, setCancellable] = useState(false)
  const refreshRef = useRef<() => void>(() => undefined)
  const generation = useRef(0)
  useEffect(() => {
    const key = ++generation.current
    let timer: ReturnType<typeof setTimeout> | undefined, loading = false, rerun = false, version = 0
    setStatus(null); setError(''); setBusy(false)
    const read = async () => {
      if (loading) { rerun = true; return }
      loading = true; rerun = false
      const request = version
      try {
        const next = await api.status(rootPath)
        if (key === generation.current && request === version) setStatus((old) => JSON.stringify(old) === JSON.stringify(next) ? old : next)
      } catch (error) {
        if (key === generation.current && request === version) setError(error instanceof Error ? error.message : String(error))
      } finally {
        loading = false
        if (rerun && key === generation.current) void read()
      }
    }
    refreshRef.current = () => { clearTimeout(timer); version++; void read() }
    const stop = api.onChange((root) => {
      if (root !== rootPath) return
      version++; clearTimeout(timer)
      timer = setTimeout(() => { void read() }, 350)
    })
    const refreshOnFocus = () => {
      version++; clearTimeout(timer); void read()
    }
    window.addEventListener('focus', refreshOnFocus)
    void read()
    return () => {
      generation.current++
      clearTimeout(timer)
      window.removeEventListener('focus', refreshOnFocus)
      stop()
    }
  }, [api, rootPath])
  const refresh = useCallback(() => { setError(''); refreshRef.current() }, [])
  const run = async (task: () => Promise<void>, options?: { cancellable?: boolean }) => {
    if (busy) return false
    const key = generation.current
    setBusy(true); setCancellable(options?.cancellable ?? !api.localNative); setError('')
    try { await task(); return key === generation.current }
    catch (error) { if (key === generation.current && !(error instanceof Error && error.name === 'AbortError')) setError(error instanceof Error ? error.message : String(error)); return false }
    finally { if (key === generation.current) { setBusy(false); setCancellable(false); refreshRef.current() } }
  }
  return { status, error, busy, cancellable, run, refresh }
}
