import { describe, expect, test } from 'vitest'

import { createLatestOnlyAsyncQueue } from './latest-only-async-queue'

async function flushAsyncQueue(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('latest only async queue', () => {
  test('runs one request at a time and only keeps the latest pending request', async () => {
    const started: string[] = []
    const resolved: string[] = []
    const activeCounts: number[] = []
    let activeCount = 0
    const completions = new Map<string, () => void>()

    const queue = createLatestOnlyAsyncQueue<string, string>({
      getKey: (request) => request,
      async run(request) {
        started.push(request)
        activeCount += 1
        activeCounts.push(activeCount)
        await new Promise<void>((resolve) => {
          completions.set(request, resolve)
        })
        activeCount -= 1
        return `${request}:done`
      },
      onResolve(_request, result) {
        resolved.push(result)
      },
      onReject() {
        throw new Error('queue request should not reject in this test')
      }
    })

    queue.enqueue('A')
    queue.enqueue('B')
    queue.enqueue('C')
    await flushAsyncQueue()

    expect(started).toEqual(['A'])
    expect(activeCounts).toEqual([1])

    completions.get('A')?.()
    await flushAsyncQueue()

    expect(started).toEqual(['A', 'C'])
    expect(resolved).toEqual(['A:done'])
    expect(activeCounts).toEqual([1, 1])
    expect(completions.has('B')).toBe(false)

    completions.get('C')?.()
    await flushAsyncQueue()

    expect(resolved).toEqual(['A:done', 'C:done'])
    expect(queue.isRunning()).toBe(false)
  })
})
