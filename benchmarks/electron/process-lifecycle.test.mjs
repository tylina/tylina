import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'

import { stopChildProcess } from './process-lifecycle.mjs'

test('lets Electron close normally before sending a signal', async () => {
  const child = createChild()
  const stopped = stopChildProcess(child.process, {
    gracefulTimeoutMs: 50,
    interruptTimeoutMs: 0,
    terminateTimeoutMs: 0,
    killTimeoutMs: 0
  })

  queueMicrotask(() => child.close())

  await stopped
  assert.deepEqual(child.signals, [])
})

test('waits after escalating from interrupt to terminate', async () => {
  const child = createChild((signal) => {
    if (signal === 'SIGTERM') child.close()
  })

  await stopChildProcess(child.process, {
    gracefulTimeoutMs: 0,
    interruptTimeoutMs: 0,
    terminateTimeoutMs: 50,
    killTimeoutMs: 0
  })

  assert.deepEqual(child.signals, ['SIGINT', 'SIGTERM'])
})

test('uses a final kill and reports a process that still does not close', async () => {
  const child = createChild()

  await assert.rejects(
    stopChildProcess(child.process, {
      gracefulTimeoutMs: 0,
      interruptTimeoutMs: 0,
      terminateTimeoutMs: 0,
      killTimeoutMs: 0
    }),
    /did not close/
  )
  assert.deepEqual(child.signals, ['SIGINT', 'SIGTERM', 'SIGKILL'])
})

function createChild(onSignal) {
  const processHandle = Object.assign(new EventEmitter(), {
    exitCode: null,
    signalCode: null,
    pid: 42,
    kill(signal) {
      fixture.signals.push(signal)
      onSignal?.(signal)
      return true
    }
  })
  const fixture = {
    process: processHandle,
    signals: [],
    close() {
      processHandle.exitCode = 0
      processHandle.emit('close', 0, null)
    }
  }
  return fixture
}
