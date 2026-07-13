import type { SourceEditPlan, WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import {
  createSourceEditorDocument,
  sourceOffsetToLspPosition
} from '../source-editor/model'
import {
  createSymbolInsertionText,
  normalizeSymbolResource,
  type TypstSymbol,
  type TypstSyntaxMode
} from './model'

export async function loadTinymistSymbols({
  session,
  workspace
}: {
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
}): Promise<TypstSymbol[]> {
  const document = createSourceEditorDocument({
    workspace,
    filePath: workspace.mainFilePath
  })
  const resource = await session.executeSyncedCommand({
    workspace,
    document,
    command: 'tinymist.getResources',
    args: ['/symbols']
  })
  return normalizeSymbolResource(resource)
}

export async function resolveTinymistSymbolInsertion({
  session,
  workspace,
  filePath,
  startOffset,
  endOffset,
  symbol,
  prepareSourceEdit
}: {
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  filePath: string
  startOffset: number
  endOffset: number
  symbol: TypstSymbol
  prepareSourceEdit(request: {
    workspace: WorkspaceState
    filePath: string
    startOffset: number
    endOffset: number
    replacement: string
  }): Promise<SourceEditPlan>
}): Promise<string> {
  const document = createSourceEditorDocument({ workspace, filePath })
  const response = await session.executeSyncedCommand<unknown>({
    workspace,
    document,
    command: 'tinymist.interactCodeContext',
    args: [{
      textDocument: { uri: document.uri },
      query: [{
        kind: 'modeAt',
        position: sourceOffsetToLspPosition(document.text, startOffset)
      }]
    }]
  })
  const mode = readModeAtResponse(response)
  const replacement = createSymbolInsertionText({
    symbol,
    mode,
    source: document.text,
    startOffset,
    endOffset
  })
  const plan = await prepareSourceEdit({
    workspace,
    filePath,
    startOffset,
    endOffset,
    replacement
  })
  return plan.replacement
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
