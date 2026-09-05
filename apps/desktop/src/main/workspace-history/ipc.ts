import type { IpcMain } from 'electron'

import {
  WORKSPACE_HISTORY_CHANNELS,
  type WorkspaceHistoryAgentEditReference,
  type WorkspaceHistoryReadRequest,
  type WorkspaceHistoryRecordRequest
} from '@tylina/editor-host/workspace-history'
import type { WorkspaceHistoryService } from './service'

export function registerWorkspaceHistoryIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: WorkspaceHistoryService
): void {
  ipcMain.handle(WORKSPACE_HISTORY_CHANNELS.record, (_event, request: unknown) => {
    const value = asObject(request)
    const agentEdit = asAgentEditReference(value.agentEdit)
    return service.record({
      rootPath: typeof value.rootPath === 'string' ? value.rootPath : '',
      mainFilePath: typeof value.mainFilePath === 'string' ? value.mainFilePath : '',
      sourceRevision: typeof value.sourceRevision === 'number' ? value.sourceRevision : -1,
      files: asStringRecord(value.files),
      ...(value.mode === 'checkpoint' ? { mode: 'checkpoint' as const } : {}),
      ...(agentEdit ? { agentEdit } : {})
    } satisfies WorkspaceHistoryRecordRequest)
  })
  ipcMain.handle(WORKSPACE_HISTORY_CHANNELS.list, (_event, rootPath: unknown) =>
    service.list(typeof rootPath === 'string' ? rootPath : '')
  )
  ipcMain.handle(WORKSPACE_HISTORY_CHANNELS.read, (_event, request: unknown) => {
    const value = asObject(request) as Partial<WorkspaceHistoryReadRequest>
    return service.read(
      typeof value.rootPath === 'string' ? value.rootPath : '',
      typeof value.id === 'string' ? value.id : ''
    )
  })
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}

function asStringRecord(value: unknown): Record<string, string> {
  const record = asObject(value)
  if (Object.values(record).some((contents) => typeof contents !== 'string')) return {}
  return record as Record<string, string>
}

function asAgentEditReference(
  value: unknown
): WorkspaceHistoryAgentEditReference | null {
  const reference = asObject(value)
  return (
    typeof reference.agentId === 'string' &&
    typeof reference.agentSessionId === 'string' &&
    typeof reference.toolCallId === 'string' &&
    typeof reference.filePath === 'string'
  )
    ? {
        agentId: reference.agentId,
        agentSessionId: reference.agentSessionId,
        toolCallId: reference.toolCallId,
        filePath: reference.filePath
      }
    : null
}
