import { EventEmitter } from 'node:events'
import { resolve } from 'node:path'

import type { App, BrowserWindow, IpcMain } from 'electron'
import { describe, expect, test, vi } from 'vitest'

import { APPLICATION_LIFECYCLE_CHANNELS } from '@tylina/editor-host/application-lifecycle'
import {
  ApplicationWindowLifecycle,
  collectTypstPathsFromArgv
} from '../../../src/main/application/window-lifecycle'

describe('application window lifecycle', () => {
  test('extracts absolute and relative Typst document paths from system argv', () => {
    expect(collectTypstPathsFromArgv([
      '/Applications/Tylina.app',
      'paper.typ',
      '../shared/NOTES.TYP',
      '--inspect=9229',
      'image.svg'
    ], '/workspace/project')).toEqual([
      resolve('/workspace/project', 'paper.typ'),
      resolve('/workspace/project', '../shared/NOTES.TYP')
    ])
  })

  test('allows a window with a terminated renderer to close without waiting for IPC', () => {
    const app = Object.assign(new EventEmitter(), { quit: vi.fn() })
    const ipcMain = new EventEmitter()
    const webContents = Object.assign(new EventEmitter(), {
      isCrashed: vi.fn(() => false),
      isDestroyed: vi.fn(() => false),
      send: vi.fn()
    })
    const window = Object.assign(new EventEmitter(), {
      close: vi.fn(),
      focus: vi.fn(),
      isDestroyed: vi.fn(() => false),
      isMinimized: vi.fn(() => false),
      restore: vi.fn(),
      show: vi.fn(),
      webContents
    })
    const lifecycle = new ApplicationWindowLifecycle({
      app: app as unknown as App,
      ipcMain: ipcMain as unknown as IpcMain,
      getWindow: () => window as unknown as BrowserWindow
    })
    lifecycle.register()
    lifecycle.attachWindow(window as unknown as BrowserWindow)
    ipcMain.emit(
      APPLICATION_LIFECYCLE_CHANNELS.readyForOpenTypstPaths,
      { sender: webContents }
    )

    webContents.emit('render-process-gone', {}, { reason: 'crashed' })
    const closeEvent = { preventDefault: vi.fn() }
    window.emit('close', closeEvent)

    expect(closeEvent.preventDefault).not.toHaveBeenCalled()
    expect(webContents.send).not.toHaveBeenCalledWith(
      APPLICATION_LIFECYCLE_CHANNELS.beforeClose,
      expect.anything()
    )
  })

  test('finishes a pending close when the renderer terminates during durability IPC', () => {
    const app = Object.assign(new EventEmitter(), { quit: vi.fn() })
    const ipcMain = new EventEmitter()
    const webContents = Object.assign(new EventEmitter(), {
      isCrashed: vi.fn(() => false),
      isDestroyed: vi.fn(() => false),
      send: vi.fn()
    })
    const window = Object.assign(new EventEmitter(), {
      close: vi.fn(),
      focus: vi.fn(),
      isDestroyed: vi.fn(() => false),
      isMinimized: vi.fn(() => false),
      restore: vi.fn(),
      show: vi.fn(),
      webContents
    })
    const lifecycle = new ApplicationWindowLifecycle({
      app: app as unknown as App,
      ipcMain: ipcMain as unknown as IpcMain,
      getWindow: () => window as unknown as BrowserWindow
    })
    lifecycle.register()
    lifecycle.attachWindow(window as unknown as BrowserWindow)
    ipcMain.emit(
      APPLICATION_LIFECYCLE_CHANNELS.readyForOpenTypstPaths,
      { sender: webContents }
    )
    window.emit('close', { preventDefault: vi.fn() })

    webContents.emit('render-process-gone', {}, { reason: 'crashed' })

    expect(window.close).toHaveBeenCalledOnce()
  })

  test('waits for main-process cleanup after quit durability is approved', async () => {
    const app = Object.assign(new EventEmitter(), { quit: vi.fn() })
    const ipcMain = new EventEmitter()
    let resolvePreparation!: () => void
    const prepareToQuit = vi.fn(() => new Promise<void>((resolve) => {
      resolvePreparation = resolve
    }))
    const webContents = Object.assign(new EventEmitter(), {
      isCrashed: vi.fn(() => false),
      isDestroyed: vi.fn(() => false),
      send: vi.fn()
    })
    const window = Object.assign(new EventEmitter(), {
      close: vi.fn(),
      focus: vi.fn(),
      isDestroyed: vi.fn(() => false),
      isMinimized: vi.fn(() => false),
      restore: vi.fn(),
      show: vi.fn(),
      webContents
    })
    const lifecycle = new ApplicationWindowLifecycle({
      app: app as unknown as App,
      ipcMain: ipcMain as unknown as IpcMain,
      getWindow: () => window as unknown as BrowserWindow,
      prepareToQuit
    })
    lifecycle.register()
    lifecycle.attachWindow(window as unknown as BrowserWindow)
    ipcMain.emit(
      APPLICATION_LIFECYCLE_CHANNELS.readyForOpenTypstPaths,
      { sender: webContents }
    )

    const beforeQuitEvent = { preventDefault: vi.fn() }
    app.emit('before-quit', beforeQuitEvent)
    expect(beforeQuitEvent.preventDefault).toHaveBeenCalledOnce()
    const requestId = webContents.send.mock.calls.at(-1)?.[1]

    ipcMain.emit(
      APPLICATION_LIFECYCLE_CHANNELS.completeClose,
      { sender: webContents },
      requestId,
      true
    )
    await vi.waitFor(() => expect(prepareToQuit).toHaveBeenCalledOnce())
    expect(app.quit).not.toHaveBeenCalled()

    const repeatedBeforeQuitEvent = { preventDefault: vi.fn() }
    app.emit('before-quit', repeatedBeforeQuitEvent)
    expect(repeatedBeforeQuitEvent.preventDefault).toHaveBeenCalledOnce()
    expect(prepareToQuit).toHaveBeenCalledOnce()

    resolvePreparation()
    await vi.waitFor(() => expect(app.quit).toHaveBeenCalledOnce())

    const closeEvent = { preventDefault: vi.fn() }
    window.emit('close', closeEvent)

    expect(closeEvent.preventDefault).not.toHaveBeenCalled()
    expect(webContents.send).toHaveBeenCalledTimes(1)
  })

  test('prepares app quit even when no renderer can answer durability IPC', async () => {
    const app = Object.assign(new EventEmitter(), { quit: vi.fn() })
    const ipcMain = new EventEmitter()
    const prepareToQuit = vi.fn(async () => undefined)
    const lifecycle = new ApplicationWindowLifecycle({
      app: app as unknown as App,
      ipcMain: ipcMain as unknown as IpcMain,
      getWindow: () => null,
      prepareToQuit
    })
    lifecycle.register()

    const beforeQuitEvent = { preventDefault: vi.fn() }
    app.emit('before-quit', beforeQuitEvent)

    expect(beforeQuitEvent.preventDefault).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(app.quit).toHaveBeenCalledOnce())
    expect(prepareToQuit).toHaveBeenCalledOnce()
  })
})
