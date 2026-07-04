import type { WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceApi } from '../../shared/source-editor-language-service'
import {
  createSourceEditorLanguageServiceWorkspace,
  type SourceEditorDiagnosticMarker,
  type SourceEditorTextDocumentContentChange
} from './source-editor-language-service-bridge'
import {
  createSourceEditorLanguageServiceClient,
  type SourceEditorLanguageServiceClient
} from './source-editor-language-service-client'
import {
  connectSourceEditorLanguageServiceDiagnostics,
  createSourceEditorLanguageServiceIpcTransport,
  initializeSourceEditorLanguageService
} from './source-editor-language-service-ipc-transport'
import { createSourceEditorDocument, type SourceEditorDocument } from './source-editor-model'

export interface SourceEditorLanguageServiceSession {
  client: SourceEditorLanguageServiceClient
  syncDocument({
    workspace,
    document,
    contentChanges
  }: {
    workspace: WorkspaceState
    document: SourceEditorDocument
    contentChanges?: SourceEditorTextDocumentContentChange[]
  }): Promise<void>
  closeDocument({ document }: { document: Pick<SourceEditorDocument, 'uri'> }): Promise<void>
  closeWorkspaceDocuments(): Promise<void>
  dispose(): void
}

export function createSourceEditorLanguageServiceSession({
  api,
  onDiagnosticMarkers
}: {
  api: SourceEditorLanguageServiceApi
  onDiagnosticMarkers?: (markers: SourceEditorDiagnosticMarker[]) => void
}): SourceEditorLanguageServiceSession {
  const transport = createSourceEditorLanguageServiceIpcTransport(api)
  const client = createSourceEditorLanguageServiceClient({ transport })
  const disconnectDiagnostics = connectSourceEditorLanguageServiceDiagnostics({
    api,
    client,
    onDiagnosticMarkers
  })
  let initializePromise: Promise<unknown> | null = null

  async function ensureInitialized(workspace: WorkspaceState): Promise<void> {
    if (!initializePromise) {
      initializePromise = initializeSourceEditorLanguageService({
        transport,
        workspace: createSourceEditorLanguageServiceWorkspace(workspace)
      })
    }

    await initializePromise
  }

  return {
    client,

    async syncDocument({ workspace, document, contentChanges }) {
      await ensureInitialized(workspace)
      await closeStaleWorkspaceDocuments({
        client,
        documents: createWorkspaceSyncDocuments({ workspace, activeDocument: document })
      })
      await syncWorkspaceDocuments({
        client,
        workspace,
        activeDocument: document,
        activeContentChanges: contentChanges
      })
    },

    async closeDocument({ document }) {
      await client.closeDocument({ document })
    },

    async closeWorkspaceDocuments() {
      await closeAllWorkspaceDocuments(client)
    },

    dispose() {
      disconnectDiagnostics()
    }
  }
}

async function syncWorkspaceDocuments({
  client,
  workspace,
  activeDocument,
  activeContentChanges
}: {
  client: SourceEditorLanguageServiceClient
  workspace: WorkspaceState
  activeDocument: SourceEditorDocument
  activeContentChanges?: SourceEditorTextDocumentContentChange[]
}): Promise<void> {
  const documents = createWorkspaceSyncDocuments({ workspace, activeDocument })

  for (const document of documents) {
    await client.syncDocument({
      document,
      contentChanges: document.uri === activeDocument.uri ? activeContentChanges : undefined
    })
  }
}

async function closeStaleWorkspaceDocuments({
  client,
  documents
}: {
  client: SourceEditorLanguageServiceClient
  documents: SourceEditorDocument[]
}): Promise<void> {
  const nextUris = new Set(documents.map((document) => document.uri))

  for (const uri of Object.keys(client.getState().openDocuments)) {
    if (!nextUris.has(uri)) {
      await client.closeDocument({ document: { uri } })
    }
  }
}

async function closeAllWorkspaceDocuments(
  client: SourceEditorLanguageServiceClient
): Promise<void> {
  for (const uri of Object.keys(client.getState().openDocuments)) {
    await client.closeDocument({ document: { uri } })
  }
}

function createWorkspaceSyncDocuments({
  workspace,
  activeDocument
}: {
  workspace: WorkspaceState
  activeDocument: SourceEditorDocument
}): SourceEditorDocument[] {
  const activeUri = activeDocument.uri
  const passiveDocuments = Object.keys(workspace.files)
    .filter((filePath) => filePath.endsWith('.typ'))
    .sort((left, right) => left.localeCompare(right, 'en'))
    .map((filePath) => createSourceEditorDocument({ workspace, filePath }))
    .filter((document) => document.uri !== activeUri)

  return [activeDocument, ...passiveDocuments]
}
