import type { SourceEditPlan, WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import {
  createSourceEditorDocument,
  type SourceEditorDocument
} from '../source-editor/model'
import {
  resolveTinymistSyntaxModeAtDocument,
  type TypstSyntaxMode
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
  prepareSourceEdit,
  syntaxMode
}: {
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  filePath: string
  startOffset: number
  endOffset: number
  symbol: TypstSymbol
  syntaxMode?: Promise<TypstSyntaxMode | null>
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
    symbol,
    syntaxMode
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
  symbol,
  syntaxMode
}: {
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  document: SourceEditorDocument
  startOffset: number
  endOffset: number
  symbol: TypstSymbol
  syntaxMode?: Promise<TypstSyntaxMode | null>
}): Promise<string> {
  const prefetchedMode = syntaxMode ? await syntaxMode : null
  const mode = prefetchedMode ?? await resolveTinymistSymbolInsertionMode({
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

export function resolveTinymistSymbolInsertionMode({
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
  return resolveTinymistSyntaxModeAtDocument({
    session,
    workspace,
    document,
    offset
  })
}
