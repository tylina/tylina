import type { IpcMain } from 'electron'

import {
  EDITOR_TOOLS_CHANNELS,
  type LoadProfilingTraceRequest
} from '@tylina/editor-host/editor-tools'

interface TraceResponse {
  ok: boolean
  status: number
  arrayBuffer(): Promise<ArrayBuffer>
}

type FetchTrace = (
  url: string,
  init: {
    redirect: 'error'
    headers: { Origin: string }
  }
) => Promise<TraceResponse>

const TINYMIST_TRACE_ORIGIN = 'vscode-webview://tylina'

export interface ProfilingTraceService {
  loadTrace(request: LoadProfilingTraceRequest): Promise<ArrayBuffer>
}

export function createProfilingTraceService({
  fetchTrace = fetch
}: {
  fetchTrace?: FetchTrace
} = {}): ProfilingTraceService {
  return {
    async loadTrace(request) {
      const url = requireTinymistLoopbackUrl(request)
      const response = await fetchTrace(url, {
        redirect: 'error',
        headers: { Origin: TINYMIST_TRACE_ORIGIN }
      })
      if (!response.ok) {
        throw new Error(`Tinymist trace server returned ${response.status}`)
      }
      return response.arrayBuffer()
    }
  }
}

export function registerProfilingTraceIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: ProfilingTraceService
): void {
  ipcMain.handle(
    EDITOR_TOOLS_CHANNELS.loadProfilingTrace,
    (_event, request: LoadProfilingTraceRequest) => service.loadTrace(request)
  )
}

function requireTinymistLoopbackUrl(request: LoadProfilingTraceRequest): string {
  let url: URL
  try {
    url = new URL(request?.url)
  } catch {
    throw new Error('Tinymist profiling trace must use a local loopback URL')
  }
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    url.username !== '' ||
    url.password !== ''
  ) {
    throw new Error('Tinymist profiling trace must use a local loopback URL')
  }
  return url.href
}
