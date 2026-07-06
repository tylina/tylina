import type { WorkspaceResource, WorkspaceState } from '@tylina/document-intelligence'

import {
  createSourceEditorUri,
  lspRangeToSourceSelection,
  sourceOffsetToLspPosition,
  sourceSelectionToLspRange,
  type LspRange,
  type SourceEditorDocument,
  type SourceEditorSelection
} from './source-editor-model'

export interface SourceEditorLanguageServiceWorkspace {
  rootPath: string
  rootUri: string
  mainFilePath: string
  mainFileUri: string
  sourceRevision: number
  workspaceFolders: SourceEditorWorkspaceFolder[]
  memoryFiles: SourceEditorMemoryFile[]
  resources: SourceEditorMemoryResource[]
}

export interface SourceEditorWorkspaceFolder {
  uri: string
  name: string
}

export interface SourceEditorMemoryFile {
  path: string
  uri: string
  text: string
}

export interface SourceEditorMemoryResource {
  path: string
  uri: string
  kind: WorkspaceResource['kind']
  contentsBase64?: string
}

export interface SourceEditorFileSystemChangeParams {
  inserts: SourceEditorFileChange[]
  removes: string[]
  isSync: boolean
}

export interface SourceEditorFileChange {
  uri: string
  content: SourceEditorFileChangeContent
}

export interface SourceEditorWorkspaceExecuteCommandParams {
  command: string
  arguments?: unknown[]
}

export type SourceEditorFileChangeContent =
  | {
      type: 'ok'
      content: string
    }
  | {
      type: 'err'
      error: string
    }

export interface SourceEditorLanguageServiceState {
  openDocuments: Record<string, SourceEditorOpenDocument>
  diagnostics?: Record<string, SourceEditorLanguageServiceDiagnostic[]>
}

export interface SourceEditorOpenDocument {
  version: number
  text: string
}

export type SourceEditorLanguageServiceNotification =
  | SourceEditorDidOpenNotification
  | SourceEditorDidChangeNotification
  | SourceEditorDidCloseNotification

export interface SourceEditorDidOpenNotification {
  method: 'textDocument/didOpen'
  params: {
    textDocument: {
      uri: string
      languageId: SourceEditorDocument['languageId']
      version: number
      text: string
    }
  }
}

export interface SourceEditorDidChangeNotification {
  method: 'textDocument/didChange'
  params: {
    textDocument: {
      uri: string
      version: number
    }
    contentChanges: SourceEditorTextDocumentContentChange[]
  }
}

export interface SourceEditorDidCloseNotification {
  method: 'textDocument/didClose'
  params: {
    textDocument: {
      uri: string
    }
  }
}

export interface SourceEditorTextDocumentContentChange {
  range?: LspRange
  rangeLength?: number
  text: string
}

export interface SourceEditorTextDocumentPositionParams {
  textDocument: {
    uri: string
  }
  position: {
    line: number
    character: number
  }
}

export type SourceEditorCompletionTriggerKind = 1 | 2 | 3

export interface SourceEditorCompletionContext {
  triggerKind: SourceEditorCompletionTriggerKind
  triggerCharacter?: string
}

export interface SourceEditorTextDocumentCompletionParams
  extends SourceEditorTextDocumentPositionParams {
  context?: SourceEditorCompletionContext
}

export interface SourceEditorFormattingOptions {
  tabSize: number
  insertSpaces: boolean
}

export interface SourceEditorTextDocumentFormattingParams {
  textDocument: {
    uri: string
  }
  options: SourceEditorFormattingOptions
}

export interface SourceEditorTextDocumentRangeFormattingParams
  extends SourceEditorTextDocumentFormattingParams {
  range: LspRange
}

export interface SourceEditorTextDocumentCodeActionParams {
  textDocument: {
    uri: string
  }
  range: LspRange
  context: {
    diagnostics: SourceEditorLanguageServiceDiagnostic[]
    only?: string[]
    triggerKind?: 1 | 2
  }
}

export interface SourceEditorTextDocumentReferencesParams {
  textDocument: {
    uri: string
  }
  position: {
    line: number
    character: number
  }
  context: {
    includeDeclaration: boolean
  }
}

export interface SourceEditorTextDocumentRenameParams
  extends SourceEditorTextDocumentPositionParams {
  newName: string
}

export interface SourceEditorTextDocumentDocumentSymbolParams {
  textDocument: {
    uri: string
  }
}

export interface SourceEditorTextDocumentDocumentLinkParams {
  textDocument: {
    uri: string
  }
}

export interface SourceEditorColor {
  red: number
  green: number
  blue: number
  alpha: number
}

export interface SourceEditorTextDocumentDocumentColorParams {
  textDocument: {
    uri: string
  }
}

export interface SourceEditorTextDocumentColorPresentationParams {
  textDocument: {
    uri: string
  }
  color: SourceEditorColor
  range: LspRange
}

export interface SourceEditorTextDocumentInlayHintParams {
  textDocument: {
    uri: string
  }
  range: LspRange
}

export interface SourceEditorTextDocumentFoldingRangeParams {
  textDocument: {
    uri: string
  }
}

export interface SourceEditorTextDocumentSelectionRangeParams {
  textDocument: {
    uri: string
  }
  positions: Array<{
    line: number
    character: number
  }>
}

export interface SourceEditorTextDocumentSemanticTokensParams {
  textDocument: {
    uri: string
  }
}

export interface SourceEditorTextDocumentSemanticTokensDeltaParams
  extends SourceEditorTextDocumentSemanticTokensParams {
  previousResultId: string
}

export interface SourceEditorLanguageServiceDiagnostic {
  range: LspRange
  severity?: 1 | 2 | 3 | 4
  message: string
  source?: string
  code?: string | number
}

export interface SourceEditorDiagnosticMarker {
  uri: string
  sourceSelection: SourceEditorSelection
  severity: 'error' | 'warning' | 'information' | 'hint'
  message: string
  source?: string
  code?: string | number
}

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
      .sort((left, right) => comparePaths(left.path, right.path))
      .map((file) => ({
        path: file.path,
        uri: createSourceEditorUri({ workspace, filePath: file.path }),
        text: file.contents
      })),
    resources: Object.values(workspace.resources)
      .sort((left, right) => comparePaths(left.path, right.path))
      .map((resource) => ({
        path: resource.path,
        uri: createSourceEditorUri({ workspace, filePath: resource.path }),
        kind: resource.kind,
        contentsBase64: resource.contentsBase64
      }))
  }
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
  const diagnosticsByUri = {
    ...(state.diagnostics ?? {}),
    [uri]: diagnostics
  }

  return {
    ...state,
    diagnostics: diagnosticsByUri
  }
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
  if (!diagnostics?.[uri]) {
    return diagnostics
  }

  const { [uri]: _closedDiagnostics, ...remainingDiagnostics } = diagnostics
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
  const normalizedRoot = normalizePath(rootPath).replace(/\/+$/u, '')
  if (isUntitledDraftRootPath(normalizedRoot)) {
    if (normalizedRoot === '/untitled') {
      return 'untitled:///'
    }

    return `untitled:///${encodePathSegments(normalizedRoot.slice(1))}`
  }

  if (normalizedRoot.startsWith('/')) {
    return `file://${encodePathSegments(normalizedRoot)}`
  }

  return `file:///${encodePathSegments(normalizedRoot)}`
}

function createWorkspaceFolderName(rootPath: string): string {
  const normalizedRoot = normalizePath(rootPath).replace(/\/+$/u, '')
  if (isUntitledDraftRootPath(normalizedRoot)) {
    return createDraftLabelFromRootPath(normalizedRoot)
  }

  return basename(normalizedRoot)
}

function isUntitledDraftRootPath(rootPath: string): boolean {
  const normalizedRootPath = normalizePath(rootPath).replace(/\/+$/u, '')
  return normalizedRootPath === '/untitled' || normalizedRootPath.startsWith('/drafts/')
}

function createDraftLabelFromRootPath(rootPath: string): string {
  const normalizedRootPath = normalizePath(rootPath).replace(/\/+$/u, '')
  if (normalizedRootPath === '/untitled') {
    return 'Untitled'
  }

  return normalizedRootPath.slice('/drafts/'.length).split('/').filter(Boolean)[0] ?? 'Untitled'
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
  return normalizePath(left).localeCompare(normalizePath(right), 'en')
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/')
}

function basename(path: string): string {
  const normalized = normalizePath(path).replace(/\/+$/u, '')
  return normalized.slice(normalized.lastIndexOf('/') + 1)
}

function encodePathSegments(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}
