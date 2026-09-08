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
  test('coalesces only consecutive pointer intents, preserving every input barrier', async () => {
    const scheduled: Array<() => void> = []
    const queue = new DocumentCommandQueue((action) => scheduled.push(action))
    const calls: string[] = []
    let release!: () => void
    queue.enqueue((settled) => { release = settled })
    const first = queue.run(() => { calls.push('old pointer') }, 'pointer').catch(() => undefined)
    const anchored = queue.run(() => { calls.push('input anchor') }, 'pointer')
    queue.enqueue((settled) => { calls.push('text'); settled() })
    const stale = queue.run(() => { calls.push('stale pointer') }, 'pointer').catch(() => undefined)
    const latest = queue.run(() => { calls.push('latest pointer') }, 'pointer')
    release()
    for (let step = 0; step < 12; step++) {
      scheduled.shift()?.()
      await Promise.resolve()
    }
    await Promise.all([first, anchored, stale, latest])
    expect(calls).toEqual(['input anchor', 'text', 'latest pointer'])
    expect(queue.isPending()).toBe(false)
  })

})

for (const inputBarrier of [false, true]) test(`supersedes active pointer presentation only without an input barrier: ${inputBarrier}`, async () => {
  const scheduled: Array<() => void> = [], effects: string[] = []
  const queue = new DocumentCommandQueue((action) => scheduled.push(action))
  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  const old = queue.run(async (isCurrent: () => boolean) => {
    await pending
    if (isCurrent()) effects.push('old Lens')
  }, 'pointer')
  if (inputBarrier) queue.enqueue((settled) => { effects.push('input at old selection'); settled() })
  const latest = queue.run(() => { effects.push('new pointer') }, 'pointer')
  release()
  for (let step = 0; step < 12; step++) { scheduled.shift()?.(); await Promise.resolve() }
  await Promise.all([old, latest])
  expect(effects).toEqual(inputBarrier ? ['old Lens', 'input at old selection', 'new pointer'] : ['new pointer'])
})
