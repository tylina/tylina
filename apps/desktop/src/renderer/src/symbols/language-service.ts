import type { SourceEditPlan, WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import { createSourceEditorDocument } from '../source-editor/model'
import { resolveTinymistSyntaxModeAt } from '../source-editor/language-service/code-context'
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
  const mode = await resolveTinymistSyntaxModeAt({
    session,
    workspace,
    filePath,
    offset: startOffset
  })
  const document = createSourceEditorDocument({ workspace, filePath })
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
