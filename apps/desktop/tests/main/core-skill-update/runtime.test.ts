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
})
