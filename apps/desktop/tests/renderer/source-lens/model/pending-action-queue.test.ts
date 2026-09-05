// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  createPendingSourceLensActionQueue,
  schedulePendingSourceLensActions
} from '../../../../../../packages/editor/src/source-lens/pending-action-queue'

afterEach(() => {
  vi.useRealTimers()
})

describe('pending Source Lens actions', () => {
  test('releases only actions owned by the trigger that became a Lens', () => {
    const queue = createPendingSourceLensActionQueue<object>()
    const firstOwner = {}
    const secondOwner = {}
    const first = vi.fn()
    const second = vi.fn()

    queue.enqueue(firstOwner, first)
    queue.enqueue(secondOwner, second)

    expect(queue.take(firstOwner)).toEqual([])
    expect(queue.take(secondOwner)).toEqual([second])
    expect(first).not.toHaveBeenCalled()
  })

  test('runs released actions after the Lens editor mount turn', () => {
    vi.useFakeTimers()
    const first = vi.fn(() => {
      throw new Error('stale command')
    })
    const second = vi.fn()

    schedulePendingSourceLensActions([first, second])
    expect(first).not.toHaveBeenCalled()

    vi.runAllTimers()
    expect(first).toHaveBeenCalledOnce()
    expect(second).toHaveBeenCalledOnce()
  })
})
