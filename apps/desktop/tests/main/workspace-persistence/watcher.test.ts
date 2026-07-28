import { describe, expect, test, vi } from 'vitest'
import { join, resolve } from 'node:path'

import { createWorkspaceFolderWatcher } from '../../../src/main/workspace-persistence/watcher'

describe('workspace folder watcher', () => {
  test('coalesces a burst of filesystem events into one invalidation', () => {
    vi.useFakeTimers()
    const emitFileChange = vi.fn<(filename: string | null) => void>()
    const close = vi.fn()
    const onInvalidate = vi.fn()
    const rootPath = resolve('project')
    const watcher = createWorkspaceFolderWatcher({
      rootPath,
      onInvalidate,
      watchPath(_path, _options, listener) {
        emitFileChange.mockImplementation((filename) => listener('change', filename))
        return { close, on: vi.fn() }
      }
    })

    emitFileChange('main.typ')
    emitFileChange(`main.typ.tylina-${process.pid}-example.tmp`)
    emitFileChange('chapter.typ')
    expect(onInvalidate).not.toHaveBeenCalled()

    vi.advanceTimersByTime(100)
    expect(onInvalidate).toHaveBeenCalledTimes(1)
    expect(onInvalidate).toHaveBeenCalledWith([
      join(rootPath, 'chapter.typ'),
      join(rootPath, 'main.typ')
    ])

    watcher.close()
    expect(close).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  test('does not invent a same-named child for a watched-root event', () => {
    vi.useFakeTimers()
    const emitFileChange = vi.fn<(filename: string | null) => void>()
    const onInvalidate = vi.fn()
    const rootPath = resolve('workspace')
    const watcher = createWorkspaceFolderWatcher({
      rootPath,
      onInvalidate,
      watchPath(_path, _options, listener) {
        emitFileChange.mockImplementation((filename) => listener('rename', filename))
        return { close: vi.fn(), on: vi.fn() }
      }
    })

    emitFileChange('workspace')
    emitFileChange('main.typ')
    vi.advanceTimersByTime(100)

    expect(onInvalidate).toHaveBeenCalledWith([join(rootPath, 'main.typ')])
    watcher.close()
    vi.useRealTimers()
  })
})
