import type { SourceEditPlan, WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import {
  createSourceEditorDocument,
  type SourceEditorDocument
} from '../source-editor/model'
import {
  resolveTinymistSyntaxModeAtDocument
} from '../source-editor/language-service/code-context'
import {
  createSymbolInsertionText,
  normalizeSymbolResource,
  type TypstSymbol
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
  const replacement = await resolveTinymistSymbolInsertionText({
    session,
    workspace,
    document,
    startOffset,
    endOffset,
    symbol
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

export async function resolveTinymistSymbolInsertionText({
  session,
  workspace,
  document,
  startOffset,
  endOffset,
  symbol
}: {
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  document: SourceEditorDocument
  startOffset: number
  endOffset: number
  symbol: TypstSymbol
}): Promise<string> {
  const mode = await resolveTinymistSyntaxModeAtDocument({
    session,
    workspace,
    document,
    offset: startOffset
  })
  return createSymbolInsertionText({
    symbol,
    mode,
    source: document.text,
    startOffset,
    endOffset
  })
}
