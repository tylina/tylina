const DEFAULT_GRACEFUL_TIMEOUT_MS = 8_000
const DEFAULT_INTERRUPT_TIMEOUT_MS = 3_000
const DEFAULT_TERMINATE_TIMEOUT_MS = 3_000
const DEFAULT_KILL_TIMEOUT_MS = 1_000

export async function stopChildProcess(
  child,
  {
    gracefulTimeoutMs = DEFAULT_GRACEFUL_TIMEOUT_MS,
    interruptTimeoutMs = DEFAULT_INTERRUPT_TIMEOUT_MS,
    terminateTimeoutMs = DEFAULT_TERMINATE_TIMEOUT_MS,
    killTimeoutMs = DEFAULT_KILL_TIMEOUT_MS
  } = {}
) {
  if (await waitForClose(child, gracefulTimeoutMs)) return

  signalChild(child, 'SIGINT')
  if (await waitForClose(child, interruptTimeoutMs)) return

  signalChild(child, 'SIGTERM')
  if (await waitForClose(child, terminateTimeoutMs)) return

  signalChild(child, 'SIGKILL')
  if (await waitForClose(child, killTimeoutMs)) return

  const processLabel = child.pid ? ` ${child.pid}` : ''
  throw new Error(`Electron child process${processLabel} did not close`)
}

function signalChild(child, signal) {
  if (!isRunning(child)) return
  try {
    child.kill(signal)
  } catch {
    // The child may have closed between the running check and the signal.
  }
}

function waitForClose(child, timeoutMs) {
  if (!isRunning(child)) return Promise.resolve(true)
  if (timeoutMs <= 0) return Promise.resolve(false)

  return new Promise((resolve) => {
    let settled = false
    const finish = (didClose) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      child.off('close', handleClose)
      resolve(didClose)
    }
    const handleClose = () => finish(true)
    const timeout = setTimeout(() => finish(!isRunning(child)), timeoutMs)
    child.once('close', handleClose)
    if (!isRunning(child)) finish(true)
  })
}

function isRunning(child) {
  return child.exitCode === null && child.signalCode === null
}
