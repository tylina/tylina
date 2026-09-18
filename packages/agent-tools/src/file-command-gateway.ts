import { z } from 'zod'

import type {
  WorkspaceFileCommandHandler
} from '@tylina/editor-host/workspace-file-commands'

import type { ToolRegistry } from './registry'

export interface TylinaMcpPublicationReceipt {
  applied: true
  saved: boolean
  persistenceError?: string
}

interface TylinaMcpSaveReceipt {
  saved: boolean
  persistenceError?: string
}

/** Keep the internal optimistic-concurrency receipt behind the host boundary. */
export function toTylinaMcpPublicationReceipt(
  value: Record<string, unknown>
): TylinaMcpPublicationReceipt {
  if (value.applied !== true || typeof value.saved !== 'boolean') {
    throw new Error('The editor returned an invalid publication receipt')
  }
  return {
    applied: true,
    saved: value.saved,
    ...(typeof value.persistenceError === 'string'
      ? { persistenceError: value.persistenceError.slice(0, 8_192) }
      : {})
  }
}

function toTylinaMcpSaveReceipt(value: Record<string, unknown>): TylinaMcpSaveReceipt {
  if (typeof value.saved !== 'boolean') {
    throw new Error('The editor returned an invalid workspace-save receipt')
  }
  return {
    saved: value.saved,
    ...(typeof value.persistenceError === 'string'
      ? { persistenceError: value.persistenceError.slice(0, 8_192) }
      : {})
  }
}

/** Native Agents own file I/O; persisting live editor state is a Tylina capability. */
export function registerWorkspaceSaveCommand(
  registry: ToolRegistry,
  command: WorkspaceFileCommandHandler
): void {
  registry.registerTool('tylina_save_workspace', {
    description: 'Persist the current canonical workspace, including pending human edits, without editing source, adding History or opening Save As. Retry this command when an edit returned applied=true and saved=false; never replay that edit. Inspect saved and persistenceError. Conflicts require user review. Saving does not validate Typst or publish to Git.',
    inputSchema: z.object({}).strict(),
    annotations: {
      title: 'Save workspace',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  }, async (_args, context) => {
    const value = toTylinaMcpSaveReceipt(await command({
      kind: 'file-command',
      operation: 'save',
      args: {}
    }, context.signal))
    return {
      structuredContent: value,
      ...(value.saved ? {} : { isError: true }),
      content: [{
        type: 'text',
        text: value.saved === true
          ? 'Workspace saved.'
          : `Workspace save is incomplete${
            typeof value.persistenceError === 'string' ? `: ${value.persistenceError}` : '.'
          }`
      }]
    }
  })
}
