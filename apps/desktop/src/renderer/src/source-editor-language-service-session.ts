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
import type { SourceEditorDocument } from './source-editor-model'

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
      await client.syncDocument({ document, contentChanges })
    },

    async closeDocument({ document }) {
      await client.closeDocument({ document })
    },

    dispose() {
      disconnectDiagnostics()
    }
  }
}
