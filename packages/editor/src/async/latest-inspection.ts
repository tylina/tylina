import { useCallback, useEffect, useRef } from 'react'

type Job = { run(): Promise<void> }

/** Optional context discovery: one active read and only the latest waiting inspection. */
export function createLatestInspectionQueue() {
  let active: Job | undefined
  let pending: Job | undefined
  let disposed = false
  const start = (job: Job) => {
    active = job
    void (async () => {
      try { await job.run() }
      catch { /* Explicit tool actions report errors; optional discovery may disappear. */ }
      finally {
        active = undefined
        const next = pending
        pending = undefined
        if (!disposed && next) start(next)
      }
    })()
  }
  return {
    schedule(run: () => Promise<void>) {
      if (disposed) return () => {}
      const job = { run }
      if (active) pending = job
      else start(job)
      return () => { if (pending === job) pending = undefined }
    },
    dispose() { disposed = true; pending = undefined }
  }
}

export function useLatestInspection(owner: unknown, rootPath: string, mainFilePath: string) {
  const ref = useRef<ReturnType<typeof createLatestInspectionQueue> | null>(null)
  useEffect(() => {
    const queue = createLatestInspectionQueue()
    ref.current = queue
    return () => { queue.dispose(); if (ref.current === queue) ref.current = null }
  }, [owner, rootPath, mainFilePath])
  return useCallback((run: () => Promise<void>) => ref.current?.schedule(run) ?? (() => {}), [owner, rootPath, mainFilePath])
}
