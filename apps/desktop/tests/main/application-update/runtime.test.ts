import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { BrowserWindow } from 'electron'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  createApplicationUpdateRuntime
} from '../../../src/main/application-update/runtime'
import { APPLICATION_UPDATE_CHANNELS } from '../../../src/shared/application-update'

const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(
    (path) => rm(path, { recursive: true, force: true })
  ))
})

describe('application update runtime', () => {
  test('checks once after the first renderer load and emits only a newer release', async () => {
    const directory = await createTemporaryDirectory()
    const handlers = new Map<string, (...args: unknown[]) => unknown>()
    const ipcMain = {
      handle: vi.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
        handlers.set(channel, handler)
      })
    }
    const send = vi.fn()
    const didFinishLoad = vi.fn<() => void>()
    const window = {
      isDestroyed: () => false,
      webContents: {
        once: vi.fn((event: string, handler: () => void) => {
          if (event === 'did-finish-load') didFinishLoad.mockImplementation(handler)
        }),
        send
      }
    } as unknown as BrowserWindow
    const loadManifest = vi.fn(async () => ({
      schemaVersion: 1,
      channel: 'stable',
      version: '0.3.0',
      downloadUrl: 'https://tylina.github.io/download/',
      releaseNotesUrl:
        'https://github.com/tylina/tylina-issues/releases/tag/v0.3.0',
      highlights: {
        en: ['Faster editing.'],
        'zh-CN': ['更快的编辑。']
      }
    }))
    const runtime = createApplicationUpdateRuntime({
      ipcMain: ipcMain as never,
      currentVersion: '0.2.0',
      preferencesFilePath: join(directory, 'updates.json'),
      backgroundCheckDelayMs: 0,
      loadManifest
    })

    runtime.attachWindow(window)
    runtime.attachWindow(window)
    expect(window.webContents.once).toHaveBeenCalledOnce()
    didFinishLoad()

    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledWith(
        APPLICATION_UPDATE_CHANNELS.available,
        expect.objectContaining({ version: '0.3.0' })
      )
    })
    expect(loadManifest).toHaveBeenCalledOnce()
    expect(handlers.has(APPLICATION_UPDATE_CHANNELS.check)).toBe(true)
    runtime.dispose()
  })

  test('keeps background network failures silent', async () => {
    const directory = await createTemporaryDirectory()
    let didFinishLoad = (): void => undefined
    const send = vi.fn()
    const runtime = createApplicationUpdateRuntime({
      ipcMain: { handle: vi.fn() } as never,
      currentVersion: '0.2.0',
      preferencesFilePath: join(directory, 'updates.json'),
      backgroundCheckDelayMs: 0,
      loadManifest: async () => {
        throw new Error('offline')
      }
    })
    runtime.attachWindow({
      isDestroyed: () => false,
      webContents: {
        once: (_event: string, handler: () => void) => {
          didFinishLoad = handler
        },
        send
      }
    } as unknown as BrowserWindow)
    didFinishLoad()

    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(send).not.toHaveBeenCalled()
    runtime.dispose()
  })
})

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'tylina-update-runtime-'))
  temporaryDirectories.push(directory)
  return directory
}
