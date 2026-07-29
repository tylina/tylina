import { EventEmitter } from 'node:events'

import type { ChildProcess } from 'node:child_process'
import { describe, expect, test, vi } from 'vitest'

import {
  ensureChildProcessExit
} from '../../../src/main/workspace-agent/child-process-lifecycle'

describe('Agent child process lifecycle', () => {
  test('does not signal a process that exits during the graceful window', async () => {
    const child = createChild()
    const exit = ensureChildProcessExit(child.process, {
      gracefulTimeoutMs: 50,
      terminateTimeoutMs: 0,
      killTimeoutMs: 0
    })

    queueMicrotask(() => child.close())

    await expect(exit).resolves.toBeUndefined()
    expect(child.kill).not.toHaveBeenCalled()
  })

  test('escalates from terminate to kill and waits for the exit event', async () => {
    const child = createChild((signal) => {
      if (signal === 'SIGKILL') child.close()
    })

    await expect(ensureChildProcessExit(child.process, {
      gracefulTimeoutMs: 0,
      terminateTimeoutMs: 0,
      killTimeoutMs: 50
    })).resolves.toBeUndefined()

    expect(child.kill.mock.calls).toEqual([
      ['SIGTERM'],
      ['SIGKILL']
    ])
  })

  test('reports a process that survives the final kill deadline', async () => {
    const child = createChild()

    await expect(ensureChildProcessExit(child.process, {
      gracefulTimeoutMs: 0,
      terminateTimeoutMs: 0,
      killTimeoutMs: 0
    })).rejects.toThrow('did not exit')
  })
})

function createChild(onKill?: (signal: NodeJS.Signals) => void): {
  process: ChildProcess
  kill: ReturnType<typeof vi.fn>
  close(): void
} {
  const emitter = new EventEmitter()
  const kill = vi.fn((signal: NodeJS.Signals) => {
    onKill?.(signal)
    return true
  })
  const process = Object.assign(emitter, {
    exitCode: null as number | null,
    signalCode: null as NodeJS.Signals | null,
    kill
  }) as unknown as ChildProcess
  return {
    process,
    kill,
    close() {
      Object.assign(process, {
        exitCode: 0,
        signalCode: null
      })
      emitter.emit('exit', 0, null)
    }
  }
}
