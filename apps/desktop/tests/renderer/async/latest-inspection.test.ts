import { expect, test, vi } from 'vitest'
import { createLatestInspectionQueue } from '../../../../../packages/editor/src/async/latest-inspection'

test('starts immediately but drops intermediate waiting context inspections', async () => {
  const queue = createLatestInspectionQueue(), started: number[] = []
  let finish!: () => void
  queue.schedule(() => { started.push(1); return new Promise<void>(resolve => { finish = resolve }) })
  queue.schedule(async () => { started.push(2) })
  queue.schedule(async () => { started.push(3) })
  expect(started).toEqual([1])
  finish()
  await vi.waitFor(() => expect(started).toEqual([1, 3]))
  queue.dispose()
})

test('cancelling a superseded job cannot cancel the newest inspection', async () => {
  const queue = createLatestInspectionQueue(), calls = vi.fn()
  let finish!: () => void
  queue.schedule(() => new Promise<void>(resolve => { finish = resolve }))
  const cancel = queue.schedule(async () => { calls('old') })
  queue.schedule(async () => { calls('new') })
  cancel(); finish()
  await vi.waitFor(() => expect(calls).toHaveBeenCalledExactlyOnceWith('new'))
  queue.dispose()
})

test('clearing a selection or disposing the workspace prevents its queued reads from starting', async () => {
  for (const dispose of [false, true]) {
    const queue = createLatestInspectionQueue(), calls = vi.fn()
    let finish!: () => void
    queue.schedule(() => new Promise<void>(resolve => { finish = resolve }))
    const cancel = queue.schedule(async () => { calls() })
    if (dispose) queue.dispose(); else cancel()
    finish()
    await Promise.resolve(); await Promise.resolve()
    expect(calls).not.toHaveBeenCalled()
    queue.dispose()
  }
})
