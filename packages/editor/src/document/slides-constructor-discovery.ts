import type {
  SlideConstructorCandidate,
  WorkspaceState
} from '@tylina/document-intelligence'

import {
  createWorkspacePathChild,
  createWorkspacePathKey,
  createWorkspacePathParent
} from '@tylina/editor-host/workspace-path'
import { createSourceEditorUri, type SourceEditorDocument } from '../source-editor/model'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'

const COMPLETION_FILE_BASENAME = '.tylina-slide-completion'
const COMPLETION_PROBE = '#none'

export async function requestSlideConstructorCandidates({
  session,
  workspace
}: {
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
}): Promise<SlideConstructorCandidate[]> {
  const mainSource = workspace.files[workspace.mainFilePath]?.contents
  if (mainSource === undefined) {
    return []
  }
  const text = `${mainSource}${mainSource.endsWith('\n') ? '' : '\n'}${COMPLETION_PROBE}`
  const filePath = createCompletionFilePath(workspace)
  const document: SourceEditorDocument = {
    filePath,
    uri: createSourceEditorUri({ workspace, filePath }),
    languageId: 'typst',
    version: workspace.sourceRevision + 1,
    text
  }
  const response = await session.requestEphemeralCompletion({
    workspace,
    document,
    offset: text.length - 'none'.length,
    context: { triggerKind: 2, triggerCharacter: '#' }
  })
  return createSlideConstructorCandidates(response)
}

export function createSlideConstructorCandidates(
  response: unknown
): SlideConstructorCandidate[] {
  const items = Array.isArray(response)
    ? response
    : isRecord(response) && Array.isArray(response.items)
      ? response.items
      : []
  const candidates: SlideConstructorCandidate[] = []
  const seen = new Set<string>()
  for (const item of items) {
    if (!isRecord(item) || item.kind !== 3 || typeof item.label !== 'string') {
      continue
    }
    const insertText = completionInsertText(item)
    if (!insertText) continue
    const insertTextFormat = item.insertTextFormat === 2 ? 'snippet' : 'plainText'
    const key = `${insertTextFormat}\u0000${insertText}`
    if (seen.has(key)) continue
    seen.add(key)
    candidates.push({ label: item.label, insertText, insertTextFormat })
  }
  return candidates
}

function createCompletionFilePath(workspace: WorkspaceState): string {
  const parentPath = createWorkspacePathParent(workspace.mainFilePath) || workspace.rootPath
  const occupied = new Set(Object.keys(workspace.files).map(createWorkspacePathKey))
  for (let suffix = 0; ; suffix += 1) {
    const basename = suffix === 0
      ? `${COMPLETION_FILE_BASENAME}.typ`
      : `${COMPLETION_FILE_BASENAME}-${suffix + 1}.typ`
    const candidate = createWorkspacePathChild({ rootPath: parentPath, relativePath: basename })
    if (!occupied.has(createWorkspacePathKey(candidate))) {
      return candidate
    }
  }
}

function completionInsertText(item: Record<string, unknown>): string | null {
  if (isRecord(item.textEdit) && typeof item.textEdit.newText === 'string') {
    return item.textEdit.newText
  }
  if (typeof item.insertText === 'string') return item.insertText
  return typeof item.label === 'string' ? item.label : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
