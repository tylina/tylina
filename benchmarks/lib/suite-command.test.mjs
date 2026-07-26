import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createBenchmarkSuiteCommand,
  createPnpmCommand
} from './suite-command.mjs'

test('uses a shell-independent pnpm command for the renderer suite', () => {
  const command = createBenchmarkSuiteCommand('renderer')

  assert.equal(command.command, 'pnpm')
  assert.equal('shell' in command, false)
  assert.equal(
    command.args.includes('benchmarks/workspace-model-performance.test.ts'),
    true
  )
})

test('preserves pnpm arguments for the cross-platform launcher', () => {
  const command = createPnpmCommand(['--version'])

  assert.deepEqual(command, {
    command: 'pnpm',
    args: ['--version']
  })
})
