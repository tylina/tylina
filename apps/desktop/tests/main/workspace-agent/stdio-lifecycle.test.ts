import { EventEmitter } from 'node:events'

import { describe, expect, test, vi } from 'vitest'

import {
  installStdioServerLifecycle
} from '../../../src/main/workspace-agent/stdio-lifecycle'

describe('stdio server lifecycle', () => {
  test('closes once when the parent closes stdin', async () => {
    const signals = new EventEmitter()
    const input = new EventEmitter()
    let resolveClose!: () => void
    const close = vi.fn(() => new Promise<void>((resolve) => {
      resolveClose = resolve
    }))
    const dispose = vi.fn()
    const exit = vi.fn()

    installStdioServerLifecycle({
      signals,
      input,
      close,
      dispose,
      exit
    })
    input.emit('end')
    input.emit('close')
    signals.emit('SIGTERM')

    expect(dispose).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
    expect(exit).not.toHaveBeenCalled()

    resolveClose()
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0))
  })

  test('still exits when cleanup fails', async () => {
    const signals = new EventEmitter()
    const input = new EventEmitter()
    const cleanupError = new Error('cleanup failed')
    const onError = vi.fn()
    const exit = vi.fn()

    installStdioServerLifecycle({
      signals,
      input,
      close: vi.fn().mockRejectedValue(cleanupError),
      dispose: vi.fn(() => {
        throw cleanupError
      }),
      exit,
      onError
    })
    signals.emit('SIGINT')

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0))
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenNthCalledWith(1, cleanupError)
    expect(onError).toHaveBeenNthCalledWith(2, cleanupError)
  })
})
