import { compilerFeaturesKey, normalizeExperimentalCompilerFeatures } from '@tylina/document-intelligence'
import { createOwnedLspRequest } from '@tylina/editor-host/owned-lsp-request'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceApi } from '@tylina/editor-host/source-editor-language-service'
import {
  createSourceEditorLanguageServiceWorkspace,
  createTinymistSourcePath,
  type SourceEditorCompletionContext,
  type SourceEditorDiagnosticMarker,
  type SourceEditorFileChange,
  type SourceEditorMemoryResource,
  type SourceEditorTextDocumentContentChange
} from './bridge'
import {
  createSourceEditorLanguageServiceClient,
  type SourceEditorLanguageServiceClient
} from './client'
import {
  connectSourceEditorLanguageServiceDiagnostics,
  createSourceEditorLanguageServiceIpcTransport,
  initializeSourceEditorLanguageService
} from './ipc-transport'
import { createSourceEditorDocument, type SourceEditorDocument } from '../model'
import type { TinymistCompileStatus } from './compile-status'
import { createDocumentReadiness } from './document-readiness'
import type { SourceEditorFileRename } from './requests'

export interface SourceEditorLanguageServiceSession {
  requestSyncedFileRename(request: { workspace: WorkspaceState; document: SourceEditorDocument;
    files: SourceEditorFileRename[]; signal?: AbortSignal }): Promise<unknown>
  client: SourceEditorLanguageServiceClient
  supportsCompletionItemResolve(): boolean
  whenDocumentReady(document: SourceEditorDocument): Promise<boolean>
  syncDocument({
    workspace,
    document,
    contentChanges
  }: {
    workspace: WorkspaceState
    document: SourceEditorDocument
    contentChanges?: SourceEditorTextDocumentContentChange[]
  }): Promise<void>
  requestEphemeralCompletion<TResponse = unknown>({
    workspace,
    document,
    offset,
    context
  }: {
    workspace: WorkspaceState
    document: SourceEditorDocument
    offset: number
    context?: SourceEditorCompletionContext
  }): Promise<TResponse>
  exportDocument({
    workspace,
    command,
    options
  }: {
    workspace: WorkspaceState
    command: string
    options: Record<string, unknown>
    signal?: AbortSignal
  }): Promise<unknown>
  executeSyncedCommand<TResponse = unknown>({
    workspace,
    document,
    command,
    args
  }: {
    workspace: WorkspaceState
    document: SourceEditorDocument
    command: string
    args?: unknown[]
  }): Promise<TResponse>
  requestSyncedDocumentSymbols<TResponse = unknown>({
    workspace,
    document
  }: {
    workspace: WorkspaceState
    document: SourceEditorDocument
  }): Promise<TResponse>
  requestSyncedWorkspaceSymbols<TResponse = unknown>({
    workspace,
    document,
    query
  }: {
    workspace: WorkspaceState
    document: SourceEditorDocument
    query?: string
  }): Promise<TResponse>
  closeDocument({ document }: { document: Pick<SourceEditorDocument, 'uri'> }): Promise<void>
  closeWorkspaceDocuments(): Promise<void>
  dispose(): void
}

export function createSourceEditorLanguageServiceSession({
  api,
  onDiagnosticMarkers,
  onCompileStatus
}: {
  api: SourceEditorLanguageServiceApi
  onDiagnosticMarkers?: (markers: SourceEditorDiagnosticMarker[]) => void
  onCompileStatus?: (status: TinymistCompileStatus) => void
}): SourceEditorLanguageServiceSession {
  const transport = createSourceEditorLanguageServiceIpcTransport(api)
  const client = createSourceEditorLanguageServiceClient({ transport })
  const readiness = createDocumentReadiness((uri) => client.getState().openDocuments[uri])
  let disposed = false
  const disconnectDiagnostics = connectSourceEditorLanguageServiceDiagnostics({
    api,
    client,
    onDiagnosticMarkers,
    onCompileStatus
  })
  let initializePromise: ReturnType<typeof createOwnedLspRequest> | null = null
  let initializedWorkspaceRootUri: string | null = null
  let configuredFeatures = '[]'
  let requestedFeatures = '[]'
  let configurePromise: Promise<void> = Promise.resolve()
  let workspaceSessionGeneration = 0
  const syncedResourceContentsByUri: SyncedResourceContentsByUri = new Map()
  let pinnedMainFilePath: string | null = null
  let supportsCompletionItemResolve = false
  const protectedEphemeralUris = new Set<string>()
  let ephemeralCompletionQueue: Promise<void> = Promise.resolve()

  async function syncCurrentDocument({
    workspace,
    document,
    contentChanges,
    signal
  }: {
    workspace: WorkspaceState
    document: SourceEditorDocument
    contentChanges?: SourceEditorTextDocumentContentChange[]
    signal?: AbortSignal
  }): Promise<boolean> {
    signal?.throwIfAborted()
    const sessionToken = await ensureInitialized(workspace, signal)
    signal?.throwIfAborted()
    if (!sessionToken) {
      return false
    }
    await syncWorkspaceResources({
      client,
      workspace,
      syncedResourceContentsByUri,
      isCurrent: () => isCurrentWorkspaceSession(sessionToken),
      signal
    })
    signal?.throwIfAborted()
    if (!isCurrentWorkspaceSession(sessionToken)) {
      return false
    }
    await closeStaleWorkspaceDocuments({
      client,
      documents: createWorkspaceSyncDocuments({ workspace, activeDocument: document }),
      protectedUris: protectedEphemeralUris,
      isCurrent: () => isCurrentWorkspaceSession(sessionToken),
      signal
    })
    signal?.throwIfAborted()
    if (!isCurrentWorkspaceSession(sessionToken)) {
      return false
    }
    await syncWorkspaceDocuments({
      client,
      workspace,
      activeDocument: document,
      activeContentChanges: contentChanges,
      isCurrent: () => isCurrentWorkspaceSession(sessionToken),
      signal
    })
    signal?.throwIfAborted()
    if (!isCurrentWorkspaceSession(sessionToken)) {
      return false
    }
    await pinWorkspaceMainFile({
      client,
      workspace,
      signal,
      isCurrent: () => isCurrentWorkspaceSession(sessionToken),
      pinnedMainFilePathRef: {
        get: () => pinnedMainFilePath,
        set: (filePath) => {
          pinnedMainFilePath = filePath
        }
      }
    })
    return isCurrentWorkspaceSession(sessionToken)
  }

  async function ensureInitialized(workspace: WorkspaceState, signal?: AbortSignal): Promise<WorkspaceSessionToken | null> {
    if (disposed) return null
    const languageServiceWorkspace = createSourceEditorLanguageServiceWorkspace(workspace)
    const features = normalizeExperimentalCompilerFeatures(workspace.experimentalFeatures)
    const featuresKey = compilerFeaturesKey(features)
    requestedFeatures = featuresKey
    if (
      initializePromise &&
      (initializePromise.cancelled || initializedWorkspaceRootUri !== languageServiceWorkspace.rootUri)
    ) {
      resetLanguageServiceWorkspaceState()
    }

    if (!initializePromise) {
      workspaceSessionGeneration += 1
      const initializingGeneration = workspaceSessionGeneration
      initializedWorkspaceRootUri = languageServiceWorkspace.rootUri
      const controller = new AbortController()
      const initialization = initializeSourceEditorLanguageService({
        transport,
        workspace: languageServiceWorkspace, signal: controller.signal
      })
        .then((result: unknown) => {
          if (
            workspaceSessionGeneration === initializingGeneration &&
            initializedWorkspaceRootUri === languageServiceWorkspace.rootUri
          ) {
            supportsCompletionItemResolve =
              isCompletionItemResolveSupportedByInitializeResult(result)
          }
          return result
        })
        .catch((error: unknown) => {
          if (
            workspaceSessionGeneration === initializingGeneration &&
            initializedWorkspaceRootUri === languageServiceWorkspace.rootUri
          ) {
            initializePromise = null
            initializedWorkspaceRootUri = null
            supportsCompletionItemResolve = false
          }
          throw error
        })
      initializePromise = createOwnedLspRequest(initialization, () => controller.abort())
    }

    const sessionToken = {
      generation: workspaceSessionGeneration,
      rootUri: languageServiceWorkspace.rootUri,
      featuresKey
    }
    await initializePromise.wait(signal)
    if (!isCurrentWorkspaceSession(sessionToken)) {
      return null
    }
    if (configuredFeatures !== featuresKey) {
      configuredFeatures = featuresKey
      configurePromise = configurePromise.catch(() => undefined).then(async () => {
        if (!isCurrentWorkspaceSession(sessionToken)) return
        await transport.notify('workspace/didChangeConfiguration', {
          settings: { typstExtraArgs: features.flatMap(feature => ['--features', feature]) }
        })
      }).catch(error => { configuredFeatures = ''; throw error })
    }
    await configurePromise
    return isCurrentWorkspaceSession(sessionToken) ? sessionToken : null
  }

  function resetLanguageServiceWorkspaceState(): void {
    readiness.invalidate()
    client.resetState()
    syncedResourceContentsByUri.clear()
    pinnedMainFilePath = null
    initializePromise = null
    configuredFeatures = '[]'
    configurePromise = Promise.resolve()
    initializedWorkspaceRootUri = null
    supportsCompletionItemResolve = false
  }

  const disconnectReset = api.onReset?.((event) => {
    // An explicit initialize for this root is already installing its fresh mirror.
    if (event.initializingRootUri !== undefined && event.initializingRootUri === initializedWorkspaceRootUri) return
    workspaceSessionGeneration += 1
    resetLanguageServiceWorkspaceState()
    onDiagnosticMarkers?.([])
  })

  return {
    async requestSyncedFileRename({ workspace, document, files, signal }) {
      if (!await syncCurrentDocument({ workspace, document, signal })) throw new Error('Tinymist workspace changed before rename')
      signal?.throwIfAborted()
      return client.requestWillRenameFiles({ files, signal })
    },
    client,

    supportsCompletionItemResolve() {
      return supportsCompletionItemResolve
    },

    whenDocumentReady: readiness.wait,

    async syncDocument({ workspace, document, contentChanges }) {
      const synchronization = syncCurrentDocument({ workspace, document, contentChanges })
      readiness.track(document, synchronization)
      await synchronization
    },

    async requestEphemeralCompletion<TResponse>({
      workspace,
      document,
      offset,
      context
    }: {
      workspace: WorkspaceState
      document: SourceEditorDocument
      offset: number
      context?: SourceEditorCompletionContext
    }) {
      const completion = ephemeralCompletionQueue.then(async (): Promise<TResponse> => {
        const sessionToken = await ensureInitialized(workspace)
        if (!sessionToken) {
          throw new Error('Tinymist workspace changed while preparing completion')
        }
        protectedEphemeralUris.add(document.uri)
        try {
          await syncWorkspaceResources({
            client,
            workspace,
            syncedResourceContentsByUri,
            isCurrent: () => isCurrentWorkspaceSession(sessionToken)
          })
          if (!isCurrentWorkspaceSession(sessionToken)) {
            throw new Error('Tinymist workspace changed while preparing completion')
          }
          await syncWorkspaceDocuments({
            client,
            workspace,
            activeDocument: document,
            isCurrent: () => isCurrentWorkspaceSession(sessionToken)
          })
          if (!isCurrentWorkspaceSession(sessionToken)) {
            throw new Error('Tinymist workspace changed while preparing completion')
          }
          await pinWorkspaceMainFile({
            client,
            workspace,
            isCurrent: () => isCurrentWorkspaceSession(sessionToken),
            pinnedMainFilePathRef: {
              get: () => pinnedMainFilePath,
              set: (filePath) => {
                pinnedMainFilePath = filePath
              }
            }
          })
          if (!isCurrentWorkspaceSession(sessionToken)) {
            throw new Error('Tinymist workspace changed while preparing completion')
          }
          return await client.requestCompletion<TResponse>({ document, offset, context })
        } finally {
          protectedEphemeralUris.delete(document.uri)
          await client.closeDocument({ document })
        }
      })
      ephemeralCompletionQueue = completion.then(() => undefined, () => undefined)
      return completion
    },

    async exportDocument({ workspace, command, options, signal }) {
      signal?.throwIfAborted()
      const document = createSourceEditorDocument({
        workspace,
        filePath: workspace.mainFilePath
      })
      const isReady = await syncCurrentDocument({ workspace, document, signal })
      signal?.throwIfAborted()
      if (!isReady) {
        throw new Error('Tinymist workspace changed while preparing the export')
      }
      return client.executeCommand({
        command, signal,
        args: [createTinymistSourcePath({ workspace, filePath: document.filePath }), options, { write: false, open: false }]
      })
    },

    async executeSyncedCommand<TResponse>({
      workspace,
      document,
      command,
      args
    }: {
      workspace: WorkspaceState
      document: SourceEditorDocument
      command: string
      args?: unknown[]
    }) {
      const isReady = await syncCurrentDocument({ workspace, document })
      if (!isReady) {
        throw new Error('Tinymist workspace changed while preparing the request')
      }
      return client.executeCommand<TResponse>({ command, args })
    },

    async requestSyncedDocumentSymbols<TResponse>({
      workspace,
      document
    }: {
      workspace: WorkspaceState
      document: SourceEditorDocument
    }) {
      const isReady = await syncCurrentDocument({ workspace, document })
      if (!isReady) {
        throw new Error('Tinymist workspace changed while preparing the outline')
      }
      return client.requestDocumentSymbols<TResponse>({ document })
    },

    async requestSyncedWorkspaceSymbols<TResponse>({
      workspace,
      document,
      query = ''
    }: {
      workspace: WorkspaceState
      document: SourceEditorDocument
      query?: string
    }) {
      const isReady = await syncCurrentDocument({ workspace, document })
      if (!isReady) {
        throw new Error('Tinymist workspace changed while preparing workspace symbols')
      }
      return client.requestWorkspaceSymbols<TResponse>({ query })
    },

    async closeDocument({ document }) {
      readiness.invalidate(document.uri)
      await client.closeDocument({ document })
    },

    async closeWorkspaceDocuments() {
      readiness.invalidate()
      workspaceSessionGeneration += 1
      await closeAllWorkspaceDocuments(client)
      await closeAllWorkspaceResources({
        client,
        syncedResourceContentsByUri
      })
    },

    dispose() {
      disposed = true
      readiness.dispose()
      disconnectDiagnostics()
      disconnectReset?.()
    }
  }

  function isCurrentWorkspaceSession(token: WorkspaceSessionToken): boolean {
    return (
      !disposed &&
      workspaceSessionGeneration === token.generation &&
      initializedWorkspaceRootUri === token.rootUri &&
      requestedFeatures === token.featuresKey
    )
  }
}

function isCompletionItemResolveSupportedByInitializeResult(result: unknown): boolean {
  if (!isRecord(result)) {
    return false
  }

  const capabilities = result.capabilities
  if (!isRecord(capabilities)) {
    return false
  }

  const completionProvider = capabilities.completionProvider
  if (!isRecord(completionProvider)) {
    return false
  }

  return completionProvider.resolveProvider === true
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

interface WorkspaceSessionToken {
  generation: number
  rootUri: string
  featuresKey: string
}

async function pinWorkspaceMainFile({
  client,
  workspace,
  pinnedMainFilePathRef,
  isCurrent,
  signal
}: {
  client: SourceEditorLanguageServiceClient
  workspace: WorkspaceState
  isCurrent: () => boolean
  signal?: AbortSignal
  pinnedMainFilePathRef: {
    get(): string | null
    set(filePath: string): void
  }
}): Promise<void> {
  if (!isCurrent() || pinnedMainFilePathRef.get() === workspace.mainFilePath) {
    return
  }

  await client.executeCommand({
    command: 'tinymist.pinMain', signal,
    args: [createTinymistSourcePath({
      workspace,
      filePath: workspace.mainFilePath
    })]
  })
  if (isCurrent()) pinnedMainFilePathRef.set(workspace.mainFilePath)
}

type ResourceContentsFingerprint = string | null
type SyncedResourceContentsByUri = Map<string, ResourceContentsFingerprint>

const RESOURCE_CONTENT_UNAVAILABLE_ERROR = 'resource content unavailable'

async function syncWorkspaceResources({
  client,
  workspace,
  syncedResourceContentsByUri,
  isCurrent,
  signal
}: {
  client: SourceEditorLanguageServiceClient
  workspace: WorkspaceState
  syncedResourceContentsByUri: SyncedResourceContentsByUri
  isCurrent: () => boolean
  signal?: AbortSignal
}): Promise<void> {
  const resources = createSourceEditorLanguageServiceWorkspace(workspace).resources
  const nextResourceContentsByUri = createResourceContentsByUri(resources)
  const inserts = resources
    .filter((resource) =>
      shouldInsertResourceChange({
        resource,
        nextResourceContentsByUri,
        syncedResourceContentsByUri
      })
    )
    .map(createResourceFileChange)
  const removes = Array.from(syncedResourceContentsByUri.keys())
    .filter((uri) => !nextResourceContentsByUri.has(uri))
    .sort(compareUris)

  if (inserts.length === 0 && removes.length === 0) {
    return
  }
  if (!isCurrent()) return

  await client.requestFileSystemChange({
    signal,
    params: {
      inserts,
      removes,
      isSync: false,
      isMemory: true
    }
  })
  if (!isCurrent()) return
  replaceSyncedResourceContents({
    syncedResourceContentsByUri,
    nextResourceContentsByUri
  })
}

async function closeAllWorkspaceResources({
  client,
  syncedResourceContentsByUri
}: {
  client: SourceEditorLanguageServiceClient
  syncedResourceContentsByUri: SyncedResourceContentsByUri
}): Promise<void> {
  const removes = Array.from(syncedResourceContentsByUri.keys()).sort(compareUris)
  if (removes.length === 0) {
    return
  }

  await client.requestFileSystemChange({
    params: {
      inserts: [],
      removes,
      isSync: false,
      isMemory: true
    }
  })
  syncedResourceContentsByUri.clear()
}

function shouldInsertResourceChange({
  resource,
  nextResourceContentsByUri,
  syncedResourceContentsByUri
}: {
  resource: SourceEditorMemoryResource
  nextResourceContentsByUri: ReadonlyMap<string, ResourceContentsFingerprint>
  syncedResourceContentsByUri: ReadonlyMap<string, ResourceContentsFingerprint>
}): boolean {
  if (!syncedResourceContentsByUri.has(resource.uri)) {
    return true
  }

  return syncedResourceContentsByUri.get(resource.uri) !== nextResourceContentsByUri.get(resource.uri)
}

function createResourceContentsByUri(
  resources: SourceEditorMemoryResource[]
): SyncedResourceContentsByUri {
  return new Map(
    resources.map((resource) => [resource.uri, createResourceContentsFingerprint(resource)])
  )
}

function createResourceContentsFingerprint(
  resource: SourceEditorMemoryResource
): ResourceContentsFingerprint {
  return typeof resource.contentsBase64 === 'string' ? resource.contentsBase64 : null
}

function createResourceFileChange(resource: SourceEditorMemoryResource): SourceEditorFileChange {
  if (typeof resource.contentsBase64 === 'string') {
    return {
      uri: resource.uri,
      content: {
        type: 'ok',
        content: resource.contentsBase64
      }
    }
  }

  return {
    uri: resource.uri,
    content: {
      type: 'err',
      error: RESOURCE_CONTENT_UNAVAILABLE_ERROR
    }
  }
}

function replaceSyncedResourceContents({
  syncedResourceContentsByUri,
  nextResourceContentsByUri
}: {
  syncedResourceContentsByUri: SyncedResourceContentsByUri
  nextResourceContentsByUri: ReadonlyMap<string, ResourceContentsFingerprint>
}): void {
  syncedResourceContentsByUri.clear()
  for (const [uri, contents] of nextResourceContentsByUri) {
    syncedResourceContentsByUri.set(uri, contents)
  }
}

async function syncWorkspaceDocuments({
  client,
  workspace,
  activeDocument,
  activeContentChanges,
  isCurrent,
  signal
}: {
  client: SourceEditorLanguageServiceClient
  workspace: WorkspaceState
  activeDocument: SourceEditorDocument
  activeContentChanges?: SourceEditorTextDocumentContentChange[]
  isCurrent: () => boolean
  signal?: AbortSignal
}): Promise<void> {
  const documents = createWorkspaceSyncDocuments({ workspace, activeDocument })

  for (const document of documents) {
    signal?.throwIfAborted()
    if (!isCurrent()) return
    await client.syncDocument({
      document,
      contentChanges: document.uri === activeDocument.uri ? activeContentChanges : undefined
    })
    if (!isCurrent()) return
  }
}

async function closeStaleWorkspaceDocuments({
  client,
  documents,
  protectedUris = new Set(),
  isCurrent,
  signal
}: {
  client: SourceEditorLanguageServiceClient
  documents: SourceEditorDocument[]
  protectedUris?: ReadonlySet<string>
  isCurrent: () => boolean
  signal?: AbortSignal
}): Promise<void> {
  const nextUris = new Set(documents.map((document) => document.uri))

  for (const uri of Object.keys(client.getState().openDocuments)) {
    signal?.throwIfAborted()
    if (!isCurrent()) return
    if (!nextUris.has(uri) && !protectedUris.has(uri)) {
      await client.closeDocument({ document: { uri } })
      if (!isCurrent()) return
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

function compareUris(left: string, right: string): number {
  return left.localeCompare(right, 'en')
}
