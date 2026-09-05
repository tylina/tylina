import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { createMonacoDiagnosticHoverContents } from './diagnostics'
import { createMonacoHover } from './language-features'
import type { SourceEditorDiagnosticMarker } from '../language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../language-service/session'
import type { SourceEditorDocument } from '../model'
import { isSameMonacoSourceEditorUri } from '../uri'
import type { SourceSelection } from '../../editor/state'

export async function createMonacoLanguageFeatureDocumentRequest({
  model,
  sourceDocument,
  languageServiceSession
}: {
  model: monaco.editor.ITextModel
  sourceDocument: SourceEditorDocument
  languageServiceSession: SourceEditorLanguageServiceSession | null
}): Promise<{
  sourceDocument: SourceEditorDocument
  languageServiceSession: SourceEditorLanguageServiceSession
} | null> {
  if (
    !languageServiceSession ||
    !isSameMonacoSourceEditorUri(model.uri.toString(), sourceDocument.uri)
  ) {
    return null
  }

  const modelVersion = model.getVersionId()
  if (!await languageServiceSession.whenDocumentReady(sourceDocument) ||
      model.isDisposed() || model.getVersionId() !== modelVersion) {
    return null
  }

  return {
    sourceDocument,
    languageServiceSession
  }
}

export async function createMonacoLanguageFeatureRequest({
  model,
  position,
  sourceDocument,
  languageServiceSession
}: {
  model: monaco.editor.ITextModel
  position: monaco.Position
  sourceDocument: SourceEditorDocument
  languageServiceSession: SourceEditorLanguageServiceSession | null
}): Promise<{
  sourceDocument: SourceEditorDocument
  languageServiceSession: SourceEditorLanguageServiceSession
  offset: number
} | null> {
  if (
    !languageServiceSession ||
    !isSameMonacoSourceEditorUri(model.uri.toString(), sourceDocument.uri)
  ) {
    return null
  }

  const modelVersion = model.getVersionId()
  if (!await languageServiceSession.whenDocumentReady(sourceDocument) ||
      model.isDisposed() || model.getVersionId() !== modelVersion) {
    return null
  }

  return {
    sourceDocument,
    languageServiceSession,
    offset: model.getOffsetAt(position)
  }
}

export async function createMonacoLanguageFeatureRangeRequest({
  model,
  range,
  sourceDocument,
  languageServiceSession
}: {
  model: monaco.editor.ITextModel
  range: monaco.IRange
  sourceDocument: SourceEditorDocument
  languageServiceSession: SourceEditorLanguageServiceSession | null
}): Promise<{
  sourceDocument: SourceEditorDocument
  languageServiceSession: SourceEditorLanguageServiceSession
  sourceRange: SourceSelection
} | null> {
  if (
    !languageServiceSession ||
    !isSameMonacoSourceEditorUri(model.uri.toString(), sourceDocument.uri)
  ) {
    return null
  }

  const modelVersion = model.getVersionId()
  if (!await languageServiceSession.whenDocumentReady(sourceDocument) ||
      model.isDisposed() || model.getVersionId() !== modelVersion) {
    return null
  }

  const start = model.getOffsetAt({
    lineNumber: range.startLineNumber,
    column: range.startColumn
  })
  const end = model.getOffsetAt({
    lineNumber: range.endLineNumber,
    column: range.endColumn
  })

  return {
    sourceDocument,
    languageServiceSession,
    sourceRange: {
      start: Math.min(start, end),
      end: Math.max(start, end)
    }
  }
}

export function createSourceEditorCompletionContextFromMonaco(
  context: monaco.languages.CompletionContext
): { triggerKind: 1 | 2 | 3; triggerCharacter?: string } {
  switch (context.triggerKind) {
    case monaco.languages.CompletionTriggerKind.Invoke:
      return { triggerKind: 1 }
    case monaco.languages.CompletionTriggerKind.TriggerCharacter:
      return {
        triggerKind: 2,
        ...(typeof context.triggerCharacter === 'string' && context.triggerCharacter.length > 0
          ? { triggerCharacter: context.triggerCharacter }
          : {})
      }
    case monaco.languages.CompletionTriggerKind.TriggerForIncompleteCompletions:
      return { triggerKind: 3 }
    default:
      return { triggerKind: 1 }
  }
}

export function createMonacoCompletionRange(
  model: monaco.editor.ITextModel,
  position: monaco.Position
): monaco.Range {
  const word = model.getWordUntilPosition(position)
  return new monaco.Range(
    position.lineNumber,
    word.startColumn,
    position.lineNumber,
    word.endColumn
  )
}

export function emptyMonacoCodeActionList(): monaco.languages.CodeActionList {
  return {
    actions: [],
    dispose() {}
  }
}

export function emptyMonacoInlayHintList(): monaco.languages.InlayHintList {
  return {
    hints: [],
    dispose() {}
  }
}

export function createSourceEditorHover({
  response,
  diagnosticMarkers,
  offset,
  uri
}: {
  response: unknown
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  offset: number
  uri: string
}): monaco.languages.Hover | null {
  const diagnosticContents = createMonacoDiagnosticHoverContents({
    markers: diagnosticMarkers,
    offset,
    uri
  })
  const lspHover = createMonacoHover({
    response,
    range: undefined
  })
  const contents = [...diagnosticContents, ...(lspHover?.contents ?? [])]
  if (contents.length === 0) {
    return null
  }

  return {
    contents,
    ...(lspHover?.range ? { range: lspHover.range } : {})
  }
}
