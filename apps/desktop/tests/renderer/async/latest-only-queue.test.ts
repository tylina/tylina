import { describe, expect, test } from 'vitest'

import { createLatestOnlyAsyncQueue } from '../../../../../packages/editor/src/async/latest-only-queue'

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

  test('starts the latest pending request after an active request rejects', async () => {
    const started: string[] = []
    const rejected: string[] = []
    const resolved: string[] = []
    const completions = new Map<string, { resolve: () => void; reject: () => void }>()

    const queue = createLatestOnlyAsyncQueue<string, string>({
      getKey: (request) => request,
      async run(request) {
        started.push(request)
        await new Promise<void>((resolve, reject) => {
          completions.set(request, { resolve, reject })
        })
        return `${request}:done`
      },
      onResolve(_request, result) {
        resolved.push(result)
      },
      onReject(request) {
        rejected.push(request)
      }
    })

    queue.enqueue('A')
    queue.enqueue('B')
    await flushAsyncQueue()

    completions.get('A')?.reject()
    await flushAsyncQueue()

    expect(rejected).toEqual(['A'])
    expect(started).toEqual(['A', 'B'])
    expect(queue.isRunning()).toBe(true)

    completions.get('B')?.resolve()
    await flushAsyncQueue()

    expect(resolved).toEqual(['B:done'])
    expect(queue.isRunning()).toBe(false)
  })

  test('does not start the next request until async result handling is acknowledged', async () => {
    const started: string[] = []
    let acknowledgeFirstResult: () => void = () => undefined

    const queue = createLatestOnlyAsyncQueue<string, string>({
      getKey: (request) => request,
      async run(request) {
        started.push(request)
        return `${request}:done`
      },
      async onResolve(request) {
        if (request === 'A') {
          await new Promise<void>((resolve) => {
            acknowledgeFirstResult = resolve
          })
        }
      },
      onReject() {
        throw new Error('queue request should not reject in this test')
      }
    })

    queue.enqueue('A')
    queue.enqueue('B')
    await flushAsyncQueue()

    expect(started).toEqual(['A'])
    expect(queue.isRunning()).toBe(true)

    acknowledgeFirstResult()
    await flushAsyncQueue()

    expect(started).toEqual(['A', 'B'])
  })

  test('can explicitly rerun the active request after acknowledgement', async () => {
    const started: string[] = []
    let acknowledgeFirstResult: () => void = () => undefined

    const queue = createLatestOnlyAsyncQueue<string, string>({
      getKey: (request) => request,
      async run(request) {
        started.push(request)
        return `${request}:done`
      },
      async onResolve() {
        if (started.length === 1) {
          await new Promise<void>((resolve) => {
            acknowledgeFirstResult = resolve
          })
        }
      },
      onReject() {
        throw new Error('queue request should not reject in this test')
      }
    })

    queue.enqueue('A')
    await flushAsyncQueue()
    queue.enqueue('A')
    queue.enqueueAfterActive('A')
    expect(started).toEqual(['A'])

    acknowledgeFirstResult()
    await flushAsyncQueue()

    expect(started).toEqual(['A', 'A'])
  })
})
