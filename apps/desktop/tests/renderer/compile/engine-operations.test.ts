import { captureEngineCancellation, unwrapEngineCancellation } from '@tylina/editor-host/engine-cancellation-ipc'
import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'
import { afterEach, expect, test, vi } from 'vitest'
import { createEngineOperations } from '@tylina/editor-host/engine-operations'
afterEach(() => vi.useRealTimers())

test('fast operations never publish; slow work becomes visible at 1000ms and settles without timers', () => {
  vi.useFakeTimers()
  const tasks = createEngineOperations()
  const changed = vi.fn()
  tasks.api.subscribe(changed)
  const finishFast = tasks.observe('document')({ kind: 'hit', cancel() {} })
  vi.advanceTimersByTime(999); finishFast()
  expect(changed).not.toHaveBeenCalled()
  const finishSlow = tasks.observe('document')({ kind: 'compile', cancel() {} })
  vi.advanceTimersByTime(999)
  expect(tasks.api.getSnapshot()).toEqual([])
  vi.advanceTimersByTime(1)
  expect(tasks.api.getSnapshot()).toEqual([{ id: 2, lane: 'document', kind: 'compile' }])
  finishSlow()
  expect(tasks.api.getSnapshot()).toEqual([])
  expect(vi.getTimerCount()).toBe(0)
  tasks.dispose()
})

test('shows the oldest slow operation per engine; cancellation reaches only its owner', () => {
  vi.useFakeTimers()
  const tasks = createEngineOperations()
  const cancel = vi.fn()
  const finish = tasks.observe('document')({ kind: 'compile', cancel })
  tasks.observe('document')({ kind: 'hit', cancel })
  tasks.observe('language')({ kind: 'hover', cancel: vi.fn() })
  vi.advanceTimersByTime(1000)
  expect(tasks.api.getSnapshot().map(({ kind }) => kind)).toEqual(['compile', 'hover'])
  tasks.api.cancel(tasks.api.getSnapshot()[0].id)
  expect(cancel).toHaveBeenCalledOnce()
  finish()
  expect(tasks.api.getSnapshot().map(({ kind }) => kind)).toEqual(['hit', 'hover'])
  tasks.api.cancel(1)
  expect(cancel).toHaveBeenCalledOnce()
  tasks.dispose()
  expect(vi.getTimerCount()).toBe(0)
})


test('native IPC preserves cancellation identity without rewriting compiler errors or results', async () => {
  const cancelled = await captureEngineCancellation(() => { throw new EngineOperationCancelled() })
  expect(() => unwrapEngineCancellation(cancelled)).toThrow(EngineOperationCancelled)
  const frame = { frameBase64: 'frame' }
  expect(unwrapEngineCancellation(await captureEngineCancellation(() => frame))).toBe(frame)
  await expect(captureEngineCancellation(() => { throw new Error('Typst error') })).rejects.toThrow('Typst error')
})

test('progress stays silent for fast tasks, updates visible work and ignores completed handles', () => {
  vi.useFakeTimers()
  const tasks = createEngineOperations(), changed = vi.fn()
  tasks.api.subscribe(changed)
  const finish = tasks.observe('document')({ kind: 'compile', cancel() {} })
  finish.update!({ phase: 'fonts', completed: 0, total: 3 })
  expect(changed).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1000)
  const old = tasks.api.getSnapshot()
  finish.update!({ phase: 'fonts', completed: 1, total: 3 })
  expect(old[0].progress?.completed).toBe(0)
  expect(tasks.api.getSnapshot()[0].progress?.completed).toBe(1)
  expect(changed).toHaveBeenCalledTimes(2)
  finish.update!({ phase: 'fonts', completed: 1, total: 3 })
  expect(changed).toHaveBeenCalledTimes(2)
  finish()
  finish.update!({ phase: 'running' })
  expect(changed).toHaveBeenCalledTimes(3)
  tasks.dispose()
})
