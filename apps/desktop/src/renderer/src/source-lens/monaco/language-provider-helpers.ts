import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { createMonacoDiagnosticHoverContents } from '../../source-editor/monaco/diagnostics'
import { createMonacoHover } from '../../source-editor/monaco/language-features'
import type { SourceEditorDiagnosticMarker } from '../../source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../../source-editor/language-service/session'
import {
  localizeSourceLensDiagnosticMarkers,
  type SourceLensLanguageContext
} from '../language-context'

export function createSourceLensHover({
  response,
  model,
  context,
  diagnosticMarkers,
  localOffset
}: {
  response: unknown
  model: monaco.editor.ITextModel
  context: SourceLensLanguageContext
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  localOffset: number
}): monaco.languages.Hover | null {
  const lensUri = model.uri.toString()
  const localizedDiagnosticMarkers = localizeSourceLensDiagnosticMarkers({
    context,
    lensUri,
    markers: diagnosticMarkers
  })
  const diagnosticContents = createMonacoDiagnosticHoverContents({
    markers: localizedDiagnosticMarkers,
    offset: localOffset,
    uri: lensUri
  })
  const lspHover = createMonacoHover({ response, range: undefined })
  const contents = [...diagnosticContents, ...(lspHover?.contents ?? [])]
  if (contents.length === 0) {
    return null
  }

  return {
    contents,
    ...(lspHover?.range ? { range: lspHover.range } : {})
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

export function createSourceLensLanguageFeatureRequest({
  model,
  modelRef,
  position,
  languageContextRef,
  languageServiceSessionRef
}: {
  model: monaco.editor.ITextModel
  modelRef: { current: monaco.editor.ITextModel | null }
  position: monaco.Position
  languageContextRef: { current: SourceLensLanguageContext | null }
  languageServiceSessionRef: {
    current: SourceEditorLanguageServiceSession | null
  }
}): {
  context: SourceLensLanguageContext
  session: SourceEditorLanguageServiceSession
  sourceOffset: number
} | null {
  if (model !== modelRef.current) {
    return null
  }

  const context = languageContextRef.current
  const session = languageServiceSessionRef.current
  if (
    !context ||
    !session ||
    !session.client.getState().openDocuments[context.document.uri]
  ) {
    return null
  }

  const localOffset = model.getOffsetAt(position)
  const sourceOffset = context.toSourceSelection({
    start: localOffset,
    end: localOffset
  }).start

  return {
    context,
    session,
    sourceOffset
  }
}

export function createSourceLensLanguageFeatureRangeRequest({
  model,
  modelRef,
  range,
  languageContextRef,
  languageServiceSessionRef
}: {
  model: monaco.editor.ITextModel
  modelRef: { current: monaco.editor.ITextModel | null }
  range: monaco.IRange
  languageContextRef: { current: SourceLensLanguageContext | null }
  languageServiceSessionRef: {
    current: SourceEditorLanguageServiceSession | null
  }
}): {
  context: SourceLensLanguageContext
  session: SourceEditorLanguageServiceSession
  sourceRange: { start: number; end: number }
} | null {
  if (model !== modelRef.current) {
    return null
  }

  const context = languageContextRef.current
  const session = languageServiceSessionRef.current
  if (
    !context ||
    !session ||
    !session.client.getState().openDocuments[context.document.uri]
  ) {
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
    context,
    session,
    sourceRange: context.toSourceSelection({
      start: Math.min(start, end),
      end: Math.max(start, end)
    })
  }
}

export function createSourceLensLanguageFeatureDocumentRequest({
  model,
  modelRef,
  languageContextRef,
  languageServiceSessionRef
}: {
  model: monaco.editor.ITextModel
  modelRef: { current: monaco.editor.ITextModel | null }
  languageContextRef: { current: SourceLensLanguageContext | null }
  languageServiceSessionRef: {
    current: SourceEditorLanguageServiceSession | null
  }
}): {
  context: SourceLensLanguageContext
  session: SourceEditorLanguageServiceSession
} | null {
  if (model !== modelRef.current) {
    return null
  }

  const context = languageContextRef.current
  const session = languageServiceSessionRef.current
  if (
    !context ||
    !session ||
    !session.client.getState().openDocuments[context.document.uri]
  ) {
    return null
  }

  return {
    context,
    session
  }
}

export function emptySourceLensMonacoInlayHintList(): monaco.languages.InlayHintList {
  return {
    hints: [],
    dispose() {}
  }
}

export function emptySourceLensMonacoCodeActionList(): monaco.languages.CodeActionList {
  return {
    actions: [],
    dispose() {}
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
