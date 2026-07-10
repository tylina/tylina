import { describe, expect, test, vi } from 'vitest'

import { createWorkspaceFolderWatcher } from '../../../src/main/workspace-persistence/watcher'

describe('workspace folder watcher', () => {
  test('coalesces a burst of filesystem events into one invalidation', () => {
    vi.useFakeTimers()
    const emitFileChange = vi.fn<() => void>()
    const close = vi.fn()
    const onInvalidate = vi.fn()
    const watcher = createWorkspaceFolderWatcher({
      rootPath: '/project',
      onInvalidate,
      watchPath(_path, _options, listener) {
        emitFileChange.mockImplementation(() => listener('change', null))
        return { close, on: vi.fn() }
      }
    })

    emitFileChange()
    emitFileChange()
    emitFileChange()
    expect(onInvalidate).not.toHaveBeenCalled()

    vi.advanceTimersByTime(100)
    expect(onInvalidate).toHaveBeenCalledTimes(1)

    watcher.close()
    expect(close).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})
