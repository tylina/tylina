import { EventEmitter } from 'node:events'

import type { BrowserWindow, IpcMain } from 'electron'
import { describe, expect, test, vi } from 'vitest'

import {
  createTylinaMcpRendererControl
} from '../../../src/main/workspace-agent/tylina-mcp-renderer-control'
import { TYLINA_MCP_CONTROL_CHANNELS } from '@tylina/editor-host/tylina-mcp-control'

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
    expect(webContents.send).toHaveBeenLastCalledWith(TYLINA_MCP_CONTROL_CHANNELS.cancel, 'pending')
    await expect(control.request({ kind: 'get-current-main-file', requestId: 'late',
      workspaceIdentityPath: '/workspace' })).rejects.toThrow('disposed')
  })

  test('cancels the owning renderer request and ignores a late result', async () => {
    const ipcMain = new EventEmitter()
    const sender = { isDestroyed: () => false, send: vi.fn() }
    const control = createTylinaMcpRendererControl({ ipcMain: ipcMain as unknown as IpcMain,
      getWindow: () => ({ isDestroyed: () => false, webContents: sender }) as unknown as BrowserWindow })
    const abort = new AbortController()
    try {
      const pending = control.request({ kind: 'set-view', requestId: 'cancelled', workspaceIdentityPath: '/workspace',
        change: { target: 'workspace', value: false } }, abort.signal)
      const rejected = expect(pending).rejects.toThrow('Cancelled')
      abort.abort(new Error('Cancelled'))
      await rejected
      expect(sender.send).toHaveBeenLastCalledWith('tylina:mcp-control:cancel', 'cancelled')
      ipcMain.emit(TYLINA_MCP_CONTROL_CHANNELS.response, { sender }, {
        requestId: 'cancelled', ok: true, result: { kind: 'get-current-main-file', mainFile: 'late.typ' }
      })
      expect(sender.send).toHaveBeenCalledTimes(2)
    } finally { control.dispose() }
  })

  test('an expired request cancels its renderer work and releases its request id', async () => {
    vi.useFakeTimers()
    const ipcMain = new EventEmitter()
    const sender = { isDestroyed: () => false, send: vi.fn() }
    const control = createTylinaMcpRendererControl({ ipcMain: ipcMain as unknown as IpcMain,
      queryTimeoutMs: 100,
      getWindow: () => ({ isDestroyed: () => false, webContents: sender }) as unknown as BrowserWindow })
    const request = { kind: 'get-current-main-file' as const, requestId: 'expiring', workspaceIdentityPath: '/workspace' }
    try {
      const rejected = expect(control.request(request)).rejects.toThrow('timed out')
      await vi.advanceTimersByTimeAsync(100)
      await rejected
      expect(sender.send).toHaveBeenLastCalledWith(TYLINA_MCP_CONTROL_CHANNELS.cancel, request.requestId)
      const next = control.request(request)
      ipcMain.emit(TYLINA_MCP_CONTROL_CHANNELS.response, { sender }, {
        requestId: request.requestId, ok: true, result: { kind: 'get-current-main-file', mainFile: 'main.typ' }
      })
      await expect(next).resolves.toMatchObject({ mainFile: 'main.typ' })
    } finally { control.dispose(); vi.useRealTimers() }
  })

  test('already aborted requests never reach the renderer', async () => {
    const ipcMain = new EventEmitter(), getWindow = vi.fn()
    const control = createTylinaMcpRendererControl({ ipcMain: ipcMain as unknown as IpcMain, getWindow })
    try {
      await expect(control.request({ kind: 'get-current-main-file', requestId: 'cancelled',
        workspaceIdentityPath: '/workspace' }, AbortSignal.abort(new Error('Cancelled')))).rejects.toThrow('Cancelled')
      expect(getWindow).not.toHaveBeenCalled()
    } finally { control.dispose() }
  })
})
