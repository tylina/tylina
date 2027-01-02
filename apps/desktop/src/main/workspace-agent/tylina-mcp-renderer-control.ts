import type { BrowserWindow, IpcMain, IpcMainEvent, WebContents } from 'electron'

import {
  TYLINA_MCP_CONTROL_CHANNELS,
  normalizeTylinaMcpRendererResponse,
  type TylinaMcpRendererRequest,
  type TylinaMcpRendererResult
} from '@tylina/editor-host/tylina-mcp-control'

interface PendingRendererRequest {
  sender: WebContents
  resolve(result: TylinaMcpRendererResult): void
  reject(error: Error): void
  cancel(error: Error): void
}

export interface TylinaMcpRendererControl {
  request(request: TylinaMcpRendererRequest, signal?: AbortSignal): Promise<TylinaMcpRendererResult>
  revokeReviewSession?(generation: string): void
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
  let disposed = false

  const handleResponse = (event: IpcMainEvent, value: unknown): void => {
    const response = normalizeTylinaMcpRendererResponse(value)
    if (!response) return
    const request = pending.get(response.requestId)
    if (!request || request.sender !== event.sender) return
    if (!response.ok || !response.result) {
      request.reject(new Error(response.error ?? 'Tylina renderer control failed'))
      return
    }
    request.resolve(response.result)
  }

  ipcMain.on(TYLINA_MCP_CONTROL_CHANNELS.response, handleResponse)

  return {
    request(request, signal) {
      if (disposed) return Promise.reject(new Error('Tylina renderer control was disposed'))
      if (signal?.aborted) return Promise.reject(signal.reason)
      const window = getWindow()
      if (!window || window.isDestroyed() || window.webContents.isDestroyed()) {
        return Promise.reject(new Error('The Tylina editor window is unavailable'))
      }
      if (pending.has(request.requestId)) {
        return Promise.reject(new Error('Duplicate Tylina renderer control request'))
      }
      if (pending.size >= 128) return Promise.reject(new Error('Too many pending Tylina renderer requests'))
      const sender = window.webContents
      const timeoutMs = request.kind === 'export-document'
        ? exportTimeoutMs
        : request.kind === 'set-main-file' || request.kind === 'file-command' || request.kind === 'get-workspace-snapshot'
          ? setMainTimeoutMs
          : queryTimeoutMs
      return new Promise<TylinaMcpRendererResult>((resolve, reject) => {
        let sent = false
        const cleanup = () => {
          pending.delete(request.requestId)
          clearTimeout(timeout)
          signal?.removeEventListener('abort', abort)
        }
        const cancel = (error: Error) => {
          cleanup()
          if (sent && !sender.isDestroyed()) {
            try { sender.send(TYLINA_MCP_CONTROL_CHANNELS.cancel, request.requestId) } catch { /* Window already closed. */ }
          }
          reject(error)
        }
        const abort = () => cancel(signal?.reason instanceof Error ? signal.reason : new Error('Tylina renderer request cancelled'))
        const timeout = setTimeout(() => cancel(new Error('Tylina renderer control timed out')), timeoutMs)
        pending.set(request.requestId, { sender, cancel,
          resolve: (result) => { cleanup(); resolve(result) }, reject: (error) => { cleanup(); reject(error) } })
        signal?.addEventListener('abort', abort, { once: true })
        try { sent = true; sender.send(TYLINA_MCP_CONTROL_CHANNELS.request, request) }
        catch (error) { cancel(error instanceof Error ? error : new Error('Tylina renderer request failed')) }
      })
    },

    revokeReviewSession(generation) {
      const window = getWindow()
      if (disposed || !window || window.isDestroyed() || window.webContents.isDestroyed()) return
      try { window.webContents.send(TYLINA_MCP_CONTROL_CHANNELS.reviewSessionRevoked, generation) }
      catch { /* A closed renderer has already lost its review queue. */ }
    },

    dispose() {
      disposed = true
      ipcMain.removeListener(TYLINA_MCP_CONTROL_CHANNELS.response, handleResponse)
      for (const request of pending.values()) {
        request.cancel(new Error('Tylina renderer control was disposed'))
      }
      pending.clear()
    }
  }
}
