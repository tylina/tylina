import { describe, expect, test, vi } from 'vitest'

import { createWorkspaceWriteQueue } from
  '../../../../../packages/editor/src/workspace/workspace-write-queue'

describe('workspace write queue', () => {
  test('waits for writes appended while an earlier write is still running', async () => {
    const queue = createWorkspaceWriteQueue()
    const firstGate = createGate()
    const secondGate = createGate()
    const order: string[] = []

    const first = queue.run(async () => {
      order.push('first-start')
      await firstGate.promise
      order.push('first-end')
    })
    const idle = queue.waitForIdle()
    let idleResolved = false
    void idle.then(() => {
      idleResolved = true
    })
    const second = queue.run(async () => {
      order.push('second-start')
      await secondGate.promise
      order.push('second-end')
    })

    await Promise.resolve()
    await Promise.resolve()
    expect(order).toEqual(['first-start'])
    expect(idleResolved).toBe(false)

    firstGate.resolve()
    await first
    await Promise.resolve()
    await Promise.resolve()
    expect(order).toEqual(['first-start', 'first-end', 'second-start'])
    expect(idleResolved).toBe(false)

    secondGate.resolve()
    await Promise.all([second, idle])
    expect(order).toEqual([
      'first-start',
      'first-end',
      'second-start',
      'second-end'
    ])
    expect(idleResolved).toBe(true)
  })

  test('keeps later writes runnable after a rejected operation', async () => {
    const queue = createWorkspaceWriteQueue()
    const failed = queue.run(() => Promise.reject(new Error('write failed')))
    const next = vi.fn().mockResolvedValue('saved')

    await expect(failed).rejects.toThrow('write failed')
    await expect(queue.run(next)).resolves.toBe('saved')
    await queue.waitForIdle()
    expect(next).toHaveBeenCalledOnce()
  })
})

function createGate(): { promise: Promise<void>; resolve(): void } {
  let resolvePromise: () => void = () => undefined
  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve
  })
  return {
    promise,
    resolve: () => resolvePromise()
  }
}
