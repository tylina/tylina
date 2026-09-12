import { ipcRenderer } from 'electron'
import type { IpcRenderer } from 'electron'

/** Keep Electron's transport wrapper out of product messages while retaining the original error as the cause. */
export async function invokeWorkspaceOperation<T>(
  channel: string,
  request: unknown,
  transport: Pick<IpcRenderer, 'invoke'> = ipcRenderer
): Promise<T> {
  try { return await transport.invoke(channel, request) }
  catch (error) {
    const prefix = `Error invoking remote method '${channel}': `
    if (!(error instanceof Error) || !error.message.startsWith(prefix)) throw error
    const detail = error.message.slice(prefix.length)
    throw new Error(detail.startsWith('Error: ') ? detail.slice(7) : detail, { cause: error })
  }
}
