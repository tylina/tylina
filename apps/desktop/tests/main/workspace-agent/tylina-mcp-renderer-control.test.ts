import { EventEmitter } from 'node:events'

import type { BrowserWindow, IpcMain } from 'electron'
import { describe, expect, test, vi } from 'vitest'

import {
  createTylinaMcpRendererControl
} from '../../../src/main/workspace-agent/tylina-mcp-renderer-control'
import { TYLINA_MCP_CONTROL_CHANNELS } from '../../../src/shared/tylina-mcp-control'

describe('Tylina MCP renderer control', () => {
  test('accepts only the matching renderer response', async () => {
    const ipcMain = new EventEmitter()
    const webContents = {
      isDestroyed: vi.fn(() => false),
      send: vi.fn()
    }
    const window = {
      isDestroyed: vi.fn(() => false),
      webContents
    }
    const control = createTylinaMcpRendererControl({
      ipcMain: ipcMain as unknown as IpcMain,
      getWindow: () => window as unknown as BrowserWindow
    })
    const request = {
      kind: 'get-current-main-file' as const,
      requestId: 'request-1',
      workspaceIdentityPath: '/drafts/test'
    }

    try {
      const resultPromise = control.request(request)
      expect(webContents.send).toHaveBeenCalledWith(
        TYLINA_MCP_CONTROL_CHANNELS.request,
        request
      )
      ipcMain.emit(TYLINA_MCP_CONTROL_CHANNELS.response, {
        sender: { other: true }
      }, {
        requestId: 'request-1',
        ok: true,
        result: { kind: 'get-current-main-file', mainFile: 'wrong.typ' }
      })
      ipcMain.emit(TYLINA_MCP_CONTROL_CHANNELS.response, {
        sender: webContents
      }, {
        requestId: 'request-1',
        ok: true,
        result: { kind: 'get-current-main-file', mainFile: 'main.typ' }
      })
      await expect(resultPromise).resolves.toEqual({
        kind: 'get-current-main-file',
        mainFile: 'main.typ'
      })
    } finally {
      control.dispose()
    }
  })

  test('rejects pending requests when disposed', async () => {
    const ipcMain = new EventEmitter()
    const webContents = {
      isDestroyed: vi.fn(() => false),
      send: vi.fn()
    }
    const control = createTylinaMcpRendererControl({
      ipcMain: ipcMain as unknown as IpcMain,
      getWindow: () => ({
        isDestroyed: () => false,
        webContents
      }) as unknown as BrowserWindow
    })
    const result = control.request({
      kind: 'get-current-main-file',
      requestId: 'pending',
      workspaceIdentityPath: '/workspace'
    })

    control.dispose()
    await expect(result).rejects.toThrow('disposed')
  })
})
