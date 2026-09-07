import { expect, test, vi } from 'vitest'
import { reportAsyncErrors } from '../../../../packages/browser-host/src/async-errors'

test('reading a host capability retains its function identity until its implementation changes', async () => {
  const original = { value: 3, async read() { return this.value } }
  const api = reportAsyncErrors(original, vi.fn())
  expect(api.read).toBe(api.read)
  expect(await api.read()).toBe(3)
  const previous = api.read
  original.read = async () => 4
  expect(api.read).not.toBe(previous)
  expect(await api.read()).toBe(4)
})

test('owner-handled read cancellation rejects its caller without becoming a persistence failure', async () => {
  const report = vi.fn()
  const abort = new AbortController()
  const read = async (signal: AbortSignal) => { signal.throwIfAborted() }
  const api = reportAsyncErrors({ read }, report, ['read'])
  abort.abort()
  await expect(api.read(abort.signal)).rejects.toBe(abort.signal.reason)
  expect(report).not.toHaveBeenCalled()
})

test('actual storage failures still report and reject with the original cause', async () => {
  const failure = new Error('Permission denied')
  const report = vi.fn()
  const api = reportAsyncErrors({ async save() { throw failure } }, report)
  await expect(api.save()).rejects.toBe(failure)
  expect(report).toHaveBeenCalledExactlyOnceWith(failure)
})
