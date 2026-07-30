import crossSpawn from 'cross-spawn'

import { createElectronViteCommand } from './preview-command.mjs'
import { stopChildProcess } from './process-lifecycle.mjs'

export function launchBenchmarkElectron({
  electronMode,
  repoRootPath,
  sidecarPath,
  mainFilePath,
  userDataPath,
  remoteDebuggingPort
}) {
  const command = createElectronViteCommand({
    mode: electronMode,
    remoteDebuggingPort,
    appArguments: mainFilePath ? [mainFilePath] : []
  })
  const child = crossSpawn(
    command.command,
    command.args,
    {
      cwd: repoRootPath,
      env: {
        ...process.env,
        TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT: String(remoteDebuggingPort),
        TYLINA_BENCHMARK_SIDECAR_TRACE: '1',
        TYLINA_TINYMIST_SIDECAR: sidecarPath,
        TYLINA_USER_DATA_DIR: userDataPath
      },
      stdio: ['ignore', 'pipe', 'pipe']
    }
  )
  let log = ''
  let disposed = false
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      log = `${log}${chunk}`.slice(-40_000)
    })
  }

  async function dispose() {
    if (disposed) return
    disposed = true
    await stopChildProcess(child)
  }

  return {
    process: child,
    readLog: () => log.trim(),
    clearLog: () => {
      log = ''
    },
    dispose
  }
}
