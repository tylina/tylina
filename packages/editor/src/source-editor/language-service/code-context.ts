import type { WorkspaceState } from '@tylina/document-intelligence'

import {
  createSourceEditorDocument,
  sourceOffsetToLspPosition,
  type SourceEditorDocument
} from '../model'
import type { SourceEditorLanguageServiceSession } from './session'

export type TypstSyntaxMode = 'math' | 'markup' | 'code' | 'comment' | 'string' | 'raw'

export async function resolveTinymistSyntaxModeAt({
  session,
  workspace,
  filePath,
  offset
}: {
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  filePath: string
  offset: number
}): Promise<TypstSyntaxMode> {
  const document = createSourceEditorDocument({ workspace, filePath })
  return resolveTinymistSyntaxModeAtDocument({
    session,
    workspace,
    document,
    offset
  })
}

export async function resolveTinymistSyntaxModeAtDocument({
  session,
  workspace,
  document,
  offset
}: {
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  document: SourceEditorDocument
  offset: number
}): Promise<TypstSyntaxMode> {
  const response = await session.executeSyncedCommand<unknown>({
    workspace,
    document,
    command: 'tinymist.interactCodeContext',
    args: [{
      textDocument: { uri: document.uri },
      query: [{
        kind: 'modeAt',
        position: sourceOffsetToLspPosition(document.text, offset)
      }]
    }]
  })
  return readModeAtResponse(response)
}

function readModeAtResponse(value: unknown): TypstSyntaxMode {
  if (!Array.isArray(value) || !isRecord(value[0])) {
    throw new Error('Tinymist returned no syntax mode for the insertion point')
  }
  const mode = value[0].mode
  if (
    mode !== 'math' &&
    mode !== 'markup' &&
    mode !== 'code' &&
    mode !== 'comment' &&
    mode !== 'string' &&
    mode !== 'raw'
  ) {
    throw new Error('Tinymist returned an invalid syntax mode for the insertion point')
  }
  return mode
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
