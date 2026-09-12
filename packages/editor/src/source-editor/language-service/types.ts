import type { WorkspaceResource } from '@tylina/document-intelligence'

import type {
  LspRange,
  SourceEditorDocument,
  SourceEditorSelection
} from '../model'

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
  /** Canonical resource buffers must survive physical filesystem notifications. */
  isMemory?: boolean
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
  | { method: 'workspace/didChangeConfiguration'; params: { settings: { typstExtraArgs: string[] } } }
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
