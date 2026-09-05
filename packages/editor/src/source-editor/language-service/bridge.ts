import type { WorkspaceState } from '@tylina/document-intelligence'
import { URI } from 'vscode-uri'

import {
  ephemeralWorkspaceRootPath,
  isVirtualWorkspaceRootPath,
  readPersistedDraftWorkspaceId
} from '@tylina/editor-host/virtual-workspace-path'
import {
  compareWorkspacePaths,
  createWorkspacePathBasename
} from '@tylina/editor-host/workspace-path'
import {
  createSourceEditorUri,
  lspRangeToSourceSelection,
  sourceOffsetToLspPosition,
  sourceSelectionToLspRange,
  type SourceEditorDocument,
  type SourceEditorSelection
} from '../model'
import {
  createSourceEditorFileUri,
  createSourceEditorUntitledUri,
  isSameMonacoSourceEditorUri
} from '../uri'
import type {
  SourceEditorLanguageServiceWorkspace,
  SourceEditorWorkspaceFolder,
  SourceEditorMemoryFile,
  SourceEditorMemoryResource,
  SourceEditorFileSystemChangeParams,
  SourceEditorFileChange,
  SourceEditorWorkspaceExecuteCommandParams,
  SourceEditorFileChangeContent,
  SourceEditorLanguageServiceState,
  SourceEditorOpenDocument,
  SourceEditorLanguageServiceNotification,
  SourceEditorDidOpenNotification,
  SourceEditorDidChangeNotification,
  SourceEditorDidCloseNotification,
  SourceEditorTextDocumentContentChange,
  SourceEditorTextDocumentPositionParams,
  SourceEditorCompletionTriggerKind,
  SourceEditorCompletionContext,
  SourceEditorTextDocumentCompletionParams,
  SourceEditorFormattingOptions,
  SourceEditorTextDocumentFormattingParams,
  SourceEditorTextDocumentRangeFormattingParams,
  SourceEditorTextDocumentCodeActionParams,
  SourceEditorTextDocumentReferencesParams,
  SourceEditorTextDocumentRenameParams,
  SourceEditorTextDocumentDocumentSymbolParams,
  SourceEditorTextDocumentDocumentLinkParams,
  SourceEditorColor,
  SourceEditorTextDocumentDocumentColorParams,
  SourceEditorTextDocumentColorPresentationParams,
  SourceEditorTextDocumentInlayHintParams,
  SourceEditorTextDocumentFoldingRangeParams,
  SourceEditorTextDocumentSelectionRangeParams,
  SourceEditorTextDocumentSemanticTokensParams,
  SourceEditorTextDocumentSemanticTokensDeltaParams,
  SourceEditorLanguageServiceDiagnostic,
  SourceEditorDiagnosticMarker
} from './types'
import { encodeUtf8Base64 } from './utf8-base64'

export type {
  SourceEditorLanguageServiceWorkspace,
  SourceEditorWorkspaceFolder,
  SourceEditorMemoryFile,
  SourceEditorMemoryResource,
  SourceEditorFileSystemChangeParams,
  SourceEditorFileChange,
  SourceEditorWorkspaceExecuteCommandParams,
  SourceEditorFileChangeContent,
  SourceEditorLanguageServiceState,
  SourceEditorOpenDocument,
  SourceEditorLanguageServiceNotification,
  SourceEditorDidOpenNotification,
  SourceEditorDidChangeNotification,
  SourceEditorDidCloseNotification,
  SourceEditorTextDocumentContentChange,
  SourceEditorTextDocumentPositionParams,
  SourceEditorCompletionTriggerKind,
  SourceEditorCompletionContext,
  SourceEditorTextDocumentCompletionParams,
  SourceEditorFormattingOptions,
  SourceEditorTextDocumentFormattingParams,
  SourceEditorTextDocumentRangeFormattingParams,
  SourceEditorTextDocumentCodeActionParams,
  SourceEditorTextDocumentReferencesParams,
  SourceEditorTextDocumentRenameParams,
  SourceEditorTextDocumentDocumentSymbolParams,
  SourceEditorTextDocumentDocumentLinkParams,
  SourceEditorColor,
  SourceEditorTextDocumentDocumentColorParams,
  SourceEditorTextDocumentColorPresentationParams,
  SourceEditorTextDocumentInlayHintParams,
  SourceEditorTextDocumentFoldingRangeParams,
  SourceEditorTextDocumentSelectionRangeParams,
  SourceEditorTextDocumentSemanticTokensParams,
  SourceEditorTextDocumentSemanticTokensDeltaParams,
  SourceEditorLanguageServiceDiagnostic,
  SourceEditorDiagnosticMarker
} from './types'

export function createSourceEditorLanguageServiceWorkspace(
  workspace: WorkspaceState
): SourceEditorLanguageServiceWorkspace {
  const rootUri = createSourceEditorRootUri(workspace.rootPath)

  return {
    rootPath: workspace.rootPath,
    rootUri,
    mainFilePath: workspace.mainFilePath,
    mainFileUri: createSourceEditorUri({ workspace, filePath: workspace.mainFilePath }),
    sourceRevision: workspace.sourceRevision,
    workspaceFolders: [
      {
        uri: rootUri,
        name: createWorkspaceFolderName(workspace.rootPath)
      }
    ],
    memoryFiles: Object.values(workspace.files)
      .filter((file) => file.path.endsWith('.typ'))
      .sort((left, right) => comparePaths(left.path, right.path))
      .map((file) => ({
        path: file.path,
        uri: createSourceEditorUri({ workspace, filePath: file.path }),
        text: file.contents
      })),
    resources: [
      ...Object.values(workspace.resources)
        .filter(
          (resource) =>
            workspace.rootAccess !== 'filesystem' ||
            resource.contentsBase64 !== undefined
        )
        .map((resource) => ({
          path: resource.path,
          uri: createSourceEditorUri({ workspace, filePath: resource.path }),
          kind: resource.kind,
          contentsBase64: resource.contentsBase64
        })),
      ...Object.values(workspace.files)
        .filter((file) => !file.path.endsWith('.typ'))
        .map((file) => ({
          path: file.path,
          uri: createSourceEditorUri({ workspace, filePath: file.path }),
          kind: 'other' as const,
          contentsBase64: encodeUtf8Base64(file.contents)
        }))
    ]
      .sort((left, right) => comparePaths(left.path, right.path))
  }
}

export function createTinymistSourcePath({
  workspace,
  filePath
}: {
  workspace: WorkspaceState
  filePath: string
}): string {
  const resource = URI.parse(createSourceEditorUri({ workspace, filePath }))
  return resource.scheme === 'untitled' ? `/untitled${resource.path}` : filePath
}

export function createSourceEditorWorkspaceExecuteCommandParams({
  command,
  args
}: {
  command: string
  args?: unknown[]
}): SourceEditorWorkspaceExecuteCommandParams {
  return args ? { command, arguments: args } : { command }
}

export function createSourceEditorTextDocumentChange({
  textBefore,
  range,
  text
}: {
  textBefore: string
  range: SourceEditorSelection
  text: string
}): SourceEditorTextDocumentContentChange {
  const normalizedRange = normalizeSelection(textBefore, range)

  return {
    range: sourceSelectionToLspRange(textBefore, normalizedRange),
    rangeLength: normalizedRange.end - normalizedRange.start,
    text
  }
}

export function createSourceEditorTextDocumentPositionParams({
  document,
  offset
}: {
  document: SourceEditorDocument
  offset: number
}): SourceEditorTextDocumentPositionParams {
  return {
    textDocument: {
      uri: document.uri
    },
    position: sourceOffsetToLspPosition(document.text, offset)
  }
}

export function createSourceEditorTextDocumentCompletionParams({
  document,
  offset,
  context
}: {
  document: SourceEditorDocument
  offset: number
  context?: SourceEditorCompletionContext
}): SourceEditorTextDocumentCompletionParams {
  return {
    ...createSourceEditorTextDocumentPositionParams({ document, offset }),
    ...(context ? { context } : {})
  }
}

export function createSourceEditorTextDocumentFormattingParams({
  document,
  options
}: {
  document: Pick<SourceEditorDocument, 'uri'>
  options: SourceEditorFormattingOptions
}): SourceEditorTextDocumentFormattingParams {
  return {
    textDocument: {
      uri: document.uri
    },
    options
  }
}

export function createSourceEditorTextDocumentRangeFormattingParams({
  document,
  range,
  options
}: {
  document: SourceEditorDocument
  range: SourceEditorSelection
  options: SourceEditorFormattingOptions
}): SourceEditorTextDocumentRangeFormattingParams {
  return {
    ...createSourceEditorTextDocumentFormattingParams({ document, options }),
    range: sourceSelectionToLspRange(document.text, normalizeSelection(document.text, range))
  }
}

export function createSourceEditorTextDocumentCodeActionParams({
  document,
  range,
  diagnostics,
  only,
  triggerKind
}: {
  document: SourceEditorDocument
  range: SourceEditorSelection
  diagnostics: SourceEditorLanguageServiceDiagnostic[]
  only?: string[]
  triggerKind?: 1 | 2
}): SourceEditorTextDocumentCodeActionParams {
  return {
    textDocument: {
      uri: document.uri
    },
    range: sourceSelectionToLspRange(document.text, normalizeSelection(document.text, range)),
    context: {
      diagnostics,
      ...(only && only.length > 0 ? { only } : {}),
      ...(triggerKind ? { triggerKind } : {})
    }
  }
}

export function createSourceEditorTextDocumentReferencesParams({
  document,
  offset,
  includeDeclaration = false
}: {
  document: SourceEditorDocument
  offset: number
  includeDeclaration?: boolean
}): SourceEditorTextDocumentReferencesParams {
  return {
    ...createSourceEditorTextDocumentPositionParams({ document, offset }),
    context: {
      includeDeclaration
    }
  }
}

export function createSourceEditorTextDocumentRenameParams({
  document,
  offset,
  newName
}: {
  document: SourceEditorDocument
  offset: number
  newName: string
}): SourceEditorTextDocumentRenameParams {
  return {
    ...createSourceEditorTextDocumentPositionParams({ document, offset }),
    newName
  }
}

export function createSourceEditorTextDocumentDocumentSymbolParams({
  document
}: {
  document: Pick<SourceEditorDocument, 'uri'>
}): SourceEditorTextDocumentDocumentSymbolParams {
  return {
    textDocument: {
      uri: document.uri
    }
  }
}

export function createSourceEditorTextDocumentDocumentLinkParams({
  document
}: {
  document: Pick<SourceEditorDocument, 'uri'>
}): SourceEditorTextDocumentDocumentLinkParams {
  return {
    textDocument: {
      uri: document.uri
    }
  }
}

export function createSourceEditorTextDocumentDocumentColorParams({
  document
}: {
  document: Pick<SourceEditorDocument, 'uri'>
}): SourceEditorTextDocumentDocumentColorParams {
  return {
    textDocument: {
      uri: document.uri
    }
  }
}

export function createSourceEditorTextDocumentColorPresentationParams({
  document,
  color,
  range
}: {
  document: SourceEditorDocument
  color: SourceEditorColor
  range: SourceEditorSelection
}): SourceEditorTextDocumentColorPresentationParams {
  return {
    textDocument: {
      uri: document.uri
    },
    color,
    range: sourceSelectionToLspRange(document.text, normalizeSelection(document.text, range))
  }
}

export function createSourceEditorTextDocumentInlayHintParams({
  document,
  range
}: {
  document: SourceEditorDocument
  range: SourceEditorSelection
}): SourceEditorTextDocumentInlayHintParams {
  return {
    textDocument: {
      uri: document.uri
    },
    range: sourceSelectionToLspRange(document.text, normalizeSelection(document.text, range))
  }
}

export function createSourceEditorTextDocumentFoldingRangeParams({
  document
}: {
  document: Pick<SourceEditorDocument, 'uri'>
}): SourceEditorTextDocumentFoldingRangeParams {
  return {
    textDocument: {
      uri: document.uri
    }
  }
}

export function createSourceEditorTextDocumentSelectionRangeParams({
  document,
  offsets
}: {
  document: SourceEditorDocument
  offsets: number[]
}): SourceEditorTextDocumentSelectionRangeParams {
  return {
    textDocument: {
      uri: document.uri
    },
    positions: offsets.map((offset) => sourceOffsetToLspPosition(document.text, offset))
  }
}

export function createSourceEditorTextDocumentSemanticTokensParams({
  document
}: {
  document: Pick<SourceEditorDocument, 'uri'>
}): SourceEditorTextDocumentSemanticTokensParams {
  return {
    textDocument: {
      uri: document.uri
    }
  }
}

export function createSourceEditorTextDocumentSemanticTokensDeltaParams({
  document,
  previousResultId
}: {
  document: Pick<SourceEditorDocument, 'uri'>
  previousResultId: string
}): SourceEditorTextDocumentSemanticTokensDeltaParams {
  return {
    ...createSourceEditorTextDocumentSemanticTokensParams({ document }),
    previousResultId
  }
}

export function filterSourceEditorDiagnosticsForSelection({
  document,
  diagnostics,
  selection
}: {
  document: SourceEditorDocument
  diagnostics: SourceEditorLanguageServiceDiagnostic[]
  selection: SourceEditorSelection
}): SourceEditorLanguageServiceDiagnostic[] {
  const normalizedSelection = normalizeSelection(document.text, selection)
  return diagnostics.filter((diagnostic) => {
    const diagnosticSelection = lspRangeToSourceSelection(document.text, diagnostic.range)
    return selectionsOverlap(normalizedSelection, diagnosticSelection)
  })
}

export function createSourceEditorDiagnosticMarkers({
  document,
  diagnostics
}: {
  document: SourceEditorDocument
  diagnostics: SourceEditorLanguageServiceDiagnostic[]
}): SourceEditorDiagnosticMarker[] {
  return diagnostics.map((diagnostic) => ({
    uri: document.uri,
    sourceSelection: lspRangeToSourceSelection(document.text, diagnostic.range),
    severity: createDiagnosticMarkerSeverity(diagnostic.severity),
    message: diagnostic.message,
    source: diagnostic.source,
    code: diagnostic.code
  }))
}

export function publishSourceEditorLanguageServiceDiagnostics({
  state,
  uri,
  diagnostics
}: {
  state: SourceEditorLanguageServiceState
  uri: string
  diagnostics: SourceEditorLanguageServiceDiagnostic[]
}): SourceEditorLanguageServiceState {
  const diagnosticsByUri = Object.fromEntries([
    ...Object.entries(state.diagnostics ?? {}).filter(
      ([candidate]) => !isSameMonacoSourceEditorUri(candidate, uri)
    ),
    [uri, diagnostics]
  ])

  return {
    ...state,
    diagnostics: diagnosticsByUri
  }
}

export function readSourceEditorLanguageServiceDiagnostics(
  diagnostics: SourceEditorLanguageServiceState['diagnostics'],
  uri: string
): SourceEditorLanguageServiceDiagnostic[] {
  const entry = Object.entries(diagnostics ?? {}).find(([candidate]) =>
    isSameMonacoSourceEditorUri(candidate, uri)
  )
  return entry?.[1] ?? []
}

export function syncSourceEditorLanguageServiceDocument({
  state,
  document,
  contentChanges
}: {
  state: SourceEditorLanguageServiceState
  document: SourceEditorDocument
  contentChanges?: SourceEditorTextDocumentContentChange[]
}): {
  state: SourceEditorLanguageServiceState
  notifications: SourceEditorLanguageServiceNotification[]
} {
  const openDocument = state.openDocuments[document.uri]
  if (!openDocument) {
    return {
      state: setOpenDocument(state, document),
      notifications: [createDidOpenNotification(document)]
    }
  }

  if (document.version <= openDocument.version || document.text === openDocument.text) {
    return {
      state,
      notifications: []
    }
  }

  return {
    state: setOpenDocument(state, document),
    notifications: [
      {
        method: 'textDocument/didChange',
        params: {
          textDocument: {
            uri: document.uri,
            version: document.version
          },
          contentChanges: contentChanges ?? [{ text: document.text }]
        }
      }
    ]
  }
}

export function closeSourceEditorLanguageServiceDocument({
  state,
  document
}: {
  state: SourceEditorLanguageServiceState
  document: Pick<SourceEditorDocument, 'uri'>
}): {
  state: SourceEditorLanguageServiceState
  notifications: SourceEditorLanguageServiceNotification[]
} {
  if (!state.openDocuments[document.uri]) {
    return {
      state,
      notifications: []
    }
  }

  const { [document.uri]: _closedDocument, ...openDocuments } = state.openDocuments
  const diagnostics = removeDiagnosticsForUri(state.diagnostics, document.uri)

  return {
    state: diagnostics ? { openDocuments, diagnostics } : { openDocuments },
    notifications: [
      {
        method: 'textDocument/didClose',
        params: {
          textDocument: {
            uri: document.uri
          }
        }
      }
    ]
  }
}

function removeDiagnosticsForUri(
  diagnostics: SourceEditorLanguageServiceState['diagnostics'],
  uri: string
): SourceEditorLanguageServiceState['diagnostics'] {
  const entries = Object.entries(diagnostics ?? {})
  const remainingDiagnostics = Object.fromEntries(
    entries.filter(([candidate]) => !isSameMonacoSourceEditorUri(candidate, uri))
  )
  if (Object.keys(remainingDiagnostics).length === entries.length) {
    return diagnostics
  }

  return Object.keys(remainingDiagnostics).length > 0 ? remainingDiagnostics : undefined
}

function createDiagnosticMarkerSeverity(
  severity: SourceEditorLanguageServiceDiagnostic['severity']
): SourceEditorDiagnosticMarker['severity'] {
  switch (severity) {
    case 1:
      return 'error'
    case 2:
      return 'warning'
    case 3:
      return 'information'
    case 4:
      return 'hint'
    default:
      return 'information'
  }
}

function selectionsOverlap(left: SourceEditorSelection, right: SourceEditorSelection): boolean {
  const leftStart = Math.min(left.start, left.end)
  const leftEnd = Math.max(left.start, left.end)
  const rightStart = Math.min(right.start, right.end)
  const rightEnd = Math.max(right.start, right.end)

  if (leftStart === leftEnd) {
    return rightStart <= leftStart && leftStart <= rightEnd
  }

  if (rightStart === rightEnd) {
    return leftStart <= rightStart && rightStart <= leftEnd
  }

  return leftStart < rightEnd && rightStart < leftEnd
}

function createDidOpenNotification(
  document: SourceEditorDocument
): SourceEditorDidOpenNotification {
  return {
    method: 'textDocument/didOpen',
    params: {
      textDocument: {
        uri: document.uri,
        languageId: document.languageId,
        version: document.version,
        text: document.text
      }
    }
  }
}

function setOpenDocument(
  state: SourceEditorLanguageServiceState,
  document: SourceEditorDocument
): SourceEditorLanguageServiceState {
  return {
    openDocuments: {
      ...state.openDocuments,
      [document.uri]: {
        version: document.version,
        text: document.text
      }
    }
  }
}

function createSourceEditorRootUri(rootPath: string): string {
  if (isVirtualWorkspaceRootPath(rootPath)) {
    return createSourceEditorUntitledUri(
      rootPath === ephemeralWorkspaceRootPath ? '/' : rootPath
    )
  }

  return createSourceEditorFileUri(rootPath)
}

function createWorkspaceFolderName(rootPath: string): string {
  if (isVirtualWorkspaceRootPath(rootPath)) {
    return rootPath === ephemeralWorkspaceRootPath
      ? 'Untitled'
      : readPersistedDraftWorkspaceId(rootPath) ?? 'Untitled'
  }

  return createWorkspacePathBasename(rootPath)
}

function normalizeSelection(text: string, selection: SourceEditorSelection): SourceEditorSelection {
  const start = clampOffset(selection.start, text.length)
  const end = clampOffset(selection.end, text.length)

  return {
    start: Math.min(start, end),
    end: Math.max(start, end)
  }
}

function clampOffset(offset: number, length: number): number {
  if (!Number.isFinite(offset)) {
    return 0
  }

  return Math.max(0, Math.min(Math.trunc(offset), length))
}

function comparePaths(left: string, right: string): number {
  return compareWorkspacePaths(left, right)
}
