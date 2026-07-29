import type { ChildProcess } from 'node:child_process'

const DEFAULT_GRACEFUL_TIMEOUT_MS = 1_000
const DEFAULT_TERMINATE_TIMEOUT_MS = 1_000
const DEFAULT_KILL_TIMEOUT_MS = 1_000

export interface ChildProcessExitOptions {
  gracefulTimeoutMs?: number
  terminateTimeoutMs?: number
  killTimeoutMs?: number
}

export async function ensureChildProcessExit(
  child: ChildProcess,
  {
    gracefulTimeoutMs = DEFAULT_GRACEFUL_TIMEOUT_MS,
    terminateTimeoutMs = DEFAULT_TERMINATE_TIMEOUT_MS,
    killTimeoutMs = DEFAULT_KILL_TIMEOUT_MS
  }: ChildProcessExitOptions = {}
): Promise<void> {
  if (await waitForChildExit(child, gracefulTimeoutMs)) return

  signalChild(child, 'SIGTERM')
  if (await waitForChildExit(child, terminateTimeoutMs)) return

  signalChild(child, 'SIGKILL')
  if (await waitForChildExit(child, killTimeoutMs)) return

  const processLabel = child.pid ? ` ${child.pid}` : ''
  throw new Error(`Agent child process${processLabel} did not exit`)
}

function signalChild(child: ChildProcess, signal: NodeJS.Signals): void {
  if (!isChildRunning(child)) return
  try {
    child.kill(signal)
  } catch {
    // The process may have exited between the running check and the signal.
  }
}

function waitForChildExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (!isChildRunning(child)) return Promise.resolve(true)
  if (timeoutMs <= 0) return Promise.resolve(false)

  return new Promise((resolve) => {
    let settled = false
    const finish = (didExit: boolean): void => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      child.off('exit', handleExit)
      resolve(didExit)
    }
    const handleExit = (): void => finish(true)
    const timeout = setTimeout(() => finish(!isChildRunning(child)), timeoutMs)
    child.once('exit', handleExit)
    if (!isChildRunning(child)) finish(true)
  })
}

function isChildRunning(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null
}
