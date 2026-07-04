import type { WorkspaceResource, WorkspaceState } from '@tylina/document-intelligence'

import {
  createSourceEditorUri,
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

export interface SourceEditorLanguageServiceState {
  openDocuments: Record<string, SourceEditorOpenDocument>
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

  return {
    state: { openDocuments },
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
  if (normalizedRoot === '/untitled') {
    return 'untitled:///'
  }

  if (normalizedRoot.startsWith('/')) {
    return `file://${encodePathSegments(normalizedRoot)}`
  }

  return `file:///${encodePathSegments(normalizedRoot)}`
}

function createWorkspaceFolderName(rootPath: string): string {
  const normalizedRoot = normalizePath(rootPath).replace(/\/+$/u, '')
  if (normalizedRoot === '/untitled') {
    return 'Untitled'
  }

  return basename(normalizedRoot)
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
