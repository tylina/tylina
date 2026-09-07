import { execFile, spawn } from 'node:child_process'

/** Installer shells can spawn downloaders. Stop the owned process tree and await close before cleanup. */
export async function executeInstaller({ command, args, env, signal, timeoutMs }: {
  command: string; args: string[]; env: NodeJS.ProcessEnv; signal: AbortSignal; timeoutMs: number
}): Promise<void> {
  signal.throwIfAborted()
  const windows = process.platform === 'win32'
  const child = spawn(command, args, { env, windowsHide: true, detached: !windows, stdio: ['ignore', 'ignore', 'pipe'] })
  let detail = '', spawnError: Error | undefined, timedOut = false, stopping: Promise<void> | undefined
  child.stderr?.on('data', (bytes: Buffer) => { if (detail.length < 1024) detail += bytes.toString('utf8').slice(0, 1024 - detail.length) })
  const stop = () => stopping ??= (async () => {
    if (!child.pid) return
    if (!windows) {
      try { process.kill(-child.pid, 'SIGKILL') }
      catch (error) { if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ESRCH')) throw error }
      return
    }
    await new Promise<void>((resolve) => {
      execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, () => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
        resolve()
      })
    })
  })()
  const abort = () => { void stop().catch(() => undefined) }
  signal.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(() => { timedOut = true; abort() }, timeoutMs)
  if (signal.aborted) abort()
  try {
    const code = await new Promise<number | null>((resolve) => {
      child.on('error', (error) => { spawnError = error })
      child.on('close', resolve)
    })
    await stopping
    signal.throwIfAborted()
    if (timedOut) throw new Error('uv installer exceeded its execution deadline')
    if (spawnError) throw spawnError
    if (code !== 0) throw new Error(detail.trim() || `uv installer exited with code ${code}`)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}
