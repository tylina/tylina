import type { BrowserWindow } from 'electron'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  createCoreSkillCollectionUpdateRuntime
} from '../../../src/main/core-skill-update/runtime'

afterEach(() => {
  vi.useRealTimers()
})

describe('core Skill collection update runtime', () => {
  test('checks once after the first renderer load without blocking startup', async () => {
    vi.useFakeTimers()
    let didFinishLoad = (): void => undefined
    const checkForUpdate = vi.fn(async () => true)
    const window = {
      isDestroyed: () => false,
      once: vi.fn(),
      webContents: {
        once: vi.fn((_event: string, handler: () => void) => {
          didFinishLoad = handler
        })
      }
    } as unknown as BrowserWindow
    const runtime = createCoreSkillCollectionUpdateRuntime({ checkForUpdate })

    runtime.attachWindow(window)
    runtime.attachWindow(window)
    expect(window.webContents.once).toHaveBeenCalledOnce()
    expect(checkForUpdate).not.toHaveBeenCalled()

    didFinishLoad()
    await vi.runAllTimersAsync()
    expect(checkForUpdate).toHaveBeenCalledOnce()
    runtime.dispose()
  })

  test('cancels a scheduled check when the application exits', async () => {
    vi.useFakeTimers()
    let didFinishLoad = (): void => undefined
    const checkForUpdate = vi.fn(async () => true)
    const runtime = createCoreSkillCollectionUpdateRuntime({ checkForUpdate })
    runtime.attachWindow({
      isDestroyed: () => false,
      once: vi.fn(),
      webContents: {
        once: (_event: string, handler: () => void) => {
          didFinishLoad = handler
        }
      }
    } as unknown as BrowserWindow)

    didFinishLoad()
    runtime.dispose()
    await vi.runAllTimersAsync()
    expect(checkForUpdate).not.toHaveBeenCalled()
  })

  test('a window closed before loading does not suppress the next startup check', async () => {
    vi.useFakeTimers()
    let closeFirst = (): void => undefined
    let loadSecond = (): void => undefined
    const checkForUpdate = vi.fn(async () => true)
    const runtime = createCoreSkillCollectionUpdateRuntime({ checkForUpdate })
    runtime.attachWindow({
      isDestroyed: () => true,
      once: (_event: string, handler: () => void) => { closeFirst = handler },
      webContents: { once: vi.fn() }
    } as unknown as BrowserWindow)

    closeFirst()
    runtime.attachWindow({
      isDestroyed: () => false,
      once: vi.fn(),
      webContents: {
        once: (_event: string, handler: () => void) => { loadSecond = handler }
      }
    } as unknown as BrowserWindow)
    loadSecond()
    await vi.runAllTimersAsync()

    expect(checkForUpdate).toHaveBeenCalledOnce()
    runtime.dispose()
  })
})
