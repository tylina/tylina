import type { BrowserWindow, IpcMain, IpcMainEvent, WebContents } from 'electron'

import {
  TYLINA_MCP_CONTROL_CHANNELS,
  normalizeTylinaMcpRendererResponse,
  type TylinaMcpRendererRequest,
  type TylinaMcpRendererResult
} from '@tylina/editor-host/tylina-mcp-control'

interface PendingRendererRequest {
  sender: WebContents
  timeout: ReturnType<typeof setTimeout>
  resolve(result: TylinaMcpRendererResult): void
  reject(error: Error): void
}

export interface TylinaMcpRendererControl {
  request(request: TylinaMcpRendererRequest): Promise<TylinaMcpRendererResult>
  dispose(): void
}

export function createTylinaMcpRendererControl({
  ipcMain,
  getWindow,
  queryTimeoutMs = 5_000,
  setMainTimeoutMs = 30_000,
  exportTimeoutMs = 120_000
}: {
  ipcMain: Pick<IpcMain, 'on' | 'removeListener'>
  getWindow(): BrowserWindow | null
  queryTimeoutMs?: number
  setMainTimeoutMs?: number
  exportTimeoutMs?: number
}): TylinaMcpRendererControl {
  const pending = new Map<string, PendingRendererRequest>()

  const handleResponse = (event: IpcMainEvent, value: unknown): void => {
    const response = normalizeTylinaMcpRendererResponse(value)
    if (!response) return
    const request = pending.get(response.requestId)
    if (!request || request.sender !== event.sender) return
    pending.delete(response.requestId)
    clearTimeout(request.timeout)
    if (!response.ok || !response.result) {
      request.reject(new Error(response.error ?? 'Tylina renderer control failed'))
      return
    }
    request.resolve(response.result)
  }

  ipcMain.on(TYLINA_MCP_CONTROL_CHANNELS.response, handleResponse)

  return {
    request(request) {
      const window = getWindow()
      if (!window || window.isDestroyed() || window.webContents.isDestroyed()) {
        return Promise.reject(new Error('The Tylina editor window is unavailable'))
      }
      if (pending.has(request.requestId)) {
        return Promise.reject(new Error('Duplicate Tylina renderer control request'))
      }
      const sender = window.webContents
      const timeoutMs = request.kind === 'export-document'
        ? exportTimeoutMs
        : request.kind === 'set-main-file'
          ? setMainTimeoutMs
          : queryTimeoutMs
      return new Promise<TylinaMcpRendererResult>((resolve, reject) => {
        const timeout = setTimeout(() => {
          pending.delete(request.requestId)
          reject(new Error('Tylina renderer control timed out'))
        }, timeoutMs)
        pending.set(request.requestId, { sender, timeout, resolve, reject })
        sender.send(TYLINA_MCP_CONTROL_CHANNELS.request, request)
      })
    },

    dispose() {
      ipcMain.removeListener(TYLINA_MCP_CONTROL_CHANNELS.response, handleResponse)
      for (const request of pending.values()) {
        clearTimeout(request.timeout)
        request.reject(new Error('Tylina renderer control was disposed'))
      }
      pending.clear()
    }
  }
}
