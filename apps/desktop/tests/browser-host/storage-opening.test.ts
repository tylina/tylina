// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import { openBrowserDatabase } from '../../../../packages/browser-host/src/storage/open-database'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

test('an opening timeout aborts a late upgrade and closes a late successful connection', async () => {
  vi.useFakeTimers()
  const request = { transaction: { abort: vi.fn() }, result: { close: vi.fn() },
    onupgradeneeded: undefined as undefined | ((event: IDBVersionChangeEvent) => void),
    onsuccess: undefined as undefined | (() => void) }
  vi.stubGlobal('indexedDB', { open: () => request })
  const upgrade = vi.fn()
  const pending = openBrowserDatabase('history', 1, { upgrade, timeoutMs: 100 })
  const failure = expect(pending).rejects.toMatchObject({ name: 'BrowserStorageError', reason: 'timeout' })
  await vi.advanceTimersByTimeAsync(100)
  await failure
  request.onupgradeneeded?.({ oldVersion: 0 } as IDBVersionChangeEvent)
  request.onsuccess?.()
  expect(upgrade).not.toHaveBeenCalled()
  expect(request.transaction.abort).toHaveBeenCalledOnce()
  expect(request.result.close).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

test('disposal cancels opening, drains late connections, and never performs their upgrade', async () => {
  const request = { transaction: { abort: vi.fn() }, result: { close: vi.fn() },
    onupgradeneeded: undefined as undefined | ((event: IDBVersionChangeEvent) => void),
    onsuccess: undefined as undefined | (() => void) }
  vi.stubGlobal('indexedDB', { open: () => request })
  const lifetime = new AbortController()
  const upgrade = vi.fn()
  const pending = openBrowserDatabase('history', 1, { upgrade, signal: lifetime.signal })
  lifetime.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  request.onupgradeneeded?.({ oldVersion: 0 } as IDBVersionChangeEvent)
  request.onsuccess?.()
  expect(upgrade).not.toHaveBeenCalled()
  expect(request.transaction.abort).toHaveBeenCalledOnce()
  expect(request.result.close).toHaveBeenCalledOnce()
})
