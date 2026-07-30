import assert from 'node:assert/strict'
import test from 'node:test'

import { createElectronViteCommand } from './preview-command.mjs'

test('passes the DevTools port directly to the Electron process', () => {
  const command = createElectronViteCommand({
    mode: 'preview',
    remoteDebuggingPort: 43127,
    appArguments: ['/tmp/workspace/main.typ']
  })

  assert.deepEqual(command, {
    command: 'pnpm',
    args: [
      '--filter',
      '@tylina/desktop',
      'exec',
      'electron-vite',
      'preview',
      '--skipBuild',
      '--',
      '--remote-debugging-port=43127',
      '/tmp/workspace/main.typ'
    ]
  })
})

test('supports the real-window development mode', () => {
  const command = createElectronViteCommand({
    mode: 'dev',
    remoteDebuggingPort: 43128
  })

  assert.equal(command.args.at(4), 'dev')
  assert.equal(command.args.includes('--skipBuild'), false)
  assert.equal(command.args.at(-1), '--remote-debugging-port=43128')
})
