import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { resolvePackagedRuntime } from './packaged-runtime.mjs'

const repoRootPath = dirname(dirname(dirname(fileURLToPath(import.meta.url))))
const packaged = resolvePackagedRuntime({ repoRootPath })
const marker = 'TYLINA_PACKAGED_PTY_OK'
const childSource = String.raw`
  const { createRequire } = require('node:module')
  const nodePty = createRequire(
    process.env.TYLINA_PACKAGED_APP_ASAR + '/package.json'
  )('node-pty')
  const isWindows = process.platform === 'win32'
  const shell = isWindows ? process.env.ComSpec || 'cmd.exe' : '/bin/sh'
  const args = isWindows
    ? ['/d', '/s', '/c', 'echo|set /p=${marker}']
    : ['-c', 'printf ${marker}']
  const terminal = nodePty.spawn(shell, args, {
    name: 'xterm-256color',
    cols: 80,
    rows: 24,
    cwd: process.cwd(),
    env: process.env
  })
  let output = ''
  let settled = false
  let timeout
  const finish = (code, stream, message) => {
    if (settled) return
    settled = true
    if (timeout) clearTimeout(timeout)
    stream.write(message, () => process.exit(code))
  }
  terminal.onData((data) => { output += data })
  terminal.onExit(() => {
    if (!output.includes('${marker}')) {
      finish(1, process.stderr, output)
      return
    }
    finish(0, process.stdout, '${marker}\\n')
  })
  timeout = setTimeout(() => {
    finish(1, process.stderr, 'Timed out waiting for packaged PTY output.\\n')
    terminal.kill()
  }, 5_000).unref()
`

const child = spawn(packaged.executablePath, ['-e', childSource], {
  env: {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    TYLINA_PACKAGED_APP_ASAR: join(packaged.resourcesPath, 'app.asar')
  },
  stdio: ['ignore', 'pipe', 'pipe']
})
let stdout = ''
let stderr = ''
child.stdout.setEncoding('utf8')
child.stderr.setEncoding('utf8')
child.stdout.on('data', (chunk) => { stdout += chunk })
child.stderr.on('data', (chunk) => { stderr += chunk })

const exitCode = await new Promise((resolve, reject) => {
  child.once('error', reject)
  child.once('exit', (code) => resolve(code))
})
if (exitCode !== 0 || !stdout.includes(marker)) {
  throw new Error([
    `Packaged PTY smoke failed with exit code ${exitCode}.`,
    `stdout: ${stdout}`,
    `stderr: ${stderr}`
  ].join('\n'))
}
process.stdout.write(`${marker}\n`)
