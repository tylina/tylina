import { describe, expect, test, vi } from 'vitest'

import {
  DocumentCommandQueue
} from '../../../../../packages/editor/src/document/document-command-queue'

describe('DocumentCommandQueue', () => {
  test('runs commands once in FIFO order when a command settles repeatedly', () => {
    const scheduled: Array<() => void> = []
    const queue = new DocumentCommandQueue((action) => scheduled.push(action))
    const calls: string[] = []
    const settles: Array<() => void> = []

    queue.enqueue((settle) => {
      calls.push('first')
      settles.push(settle)
    })
    queue.enqueue((settle) => {
      calls.push('second')
      settle()
    })

    expect(calls).toEqual(['first'])
    settles[0]!()
    settles[0]!()
    expect(scheduled).toHaveLength(1)

    scheduled.shift()?.()
    expect(calls).toEqual(['first', 'second'])
    expect(scheduled).toHaveLength(1)
    scheduled.shift()?.()
    expect(calls).toEqual(['first', 'second'])
  })

  test('continues after a command throws synchronously', () => {
    const scheduled: Array<() => void> = []
    const queue = new DocumentCommandQueue((action) => scheduled.push(action))
    const next = vi.fn((settle: () => void) => settle())

    queue.enqueue(() => {
      throw new Error('failed command')
    })
    queue.enqueue(next)

    expect(next).not.toHaveBeenCalled()
    scheduled.shift()?.()
    expect(next).toHaveBeenCalledOnce()
  })

  test('retains only commands that opt into the cancellation reason', () => {
    const scheduled: Array<() => void> = []
    const queue = new DocumentCommandQueue((action) => scheduled.push(action))
    const cancelled = vi.fn()
    const settles: Array<() => void> = []
    const retained = vi.fn((settle: () => void) => settle())

    queue.enqueue((settle) => { settles.push(settle) })
    queue.enqueue(vi.fn(), cancelled)
    queue.enqueue(retained, cancelled, { sourceLens: true })
    queue.cancelPending('source-lens')

    expect(cancelled).toHaveBeenCalledOnce()
    expect(cancelled).toHaveBeenCalledWith('source-lens')
    settles[0]!()
    scheduled.shift()?.()
    expect(retained).toHaveBeenCalledOnce()
  })
})
