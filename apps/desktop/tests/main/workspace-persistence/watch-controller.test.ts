import { expect, test, vi } from 'vitest'
import { createWorkspaceWatchController } from '../../../src/main/workspace-persistence/watch-controller'

function deferred() {
  let resolve!: () => void, reject!: (error: Error) => void
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

test('watch setup waits for its backend and propagates an active initialization error', async () => {
  const ready = deferred(), close = vi.fn(), createFolderWatcher = vi.fn(() => ({ ready: ready.promise, close }))
  const controller = createWorkspaceWatchController({ draftsDirPath: '/unused', createFolderWatcher })
  const operation = controller.watch('/workspace', vi.fn())
  await vi.waitFor(() => expect(createFolderWatcher).toHaveBeenCalledOnce())
  let settled = false
  void operation.then(() => { settled = true }, () => { settled = true })
  expect(settled).toBe(false)
  ready.reject(new Error('Watcher unavailable'))
  await expect(operation).rejects.toThrow('Watcher unavailable')
  expect(close).toHaveBeenCalledOnce()
  controller.dispose()
})

test('late failure from a replaced watch neither leaks an error nor closes the current watch', async () => {
  const ready = deferred(), oldClose = vi.fn(), newClose = vi.fn()
  const createFolderWatcher = vi.fn()
    .mockReturnValueOnce({ ready: ready.promise, close: oldClose })
    .mockReturnValueOnce({ ready: Promise.resolve(), close: newClose })
  const controller = createWorkspaceWatchController({ draftsDirPath: '/unused', createFolderWatcher })
  const first = controller.watch('/first-workspace', vi.fn())
  await vi.waitFor(() => expect(createFolderWatcher).toHaveBeenCalledTimes(1))
  await controller.watch('/second-workspace', vi.fn())
  ready.reject(new Error('Disposed backend'))
  await expect(first).resolves.toBeUndefined()
  expect(oldClose).toHaveBeenCalledOnce()
  expect(newClose).not.toHaveBeenCalled()
  controller.dispose()
  expect(newClose).toHaveBeenCalledOnce()
})
