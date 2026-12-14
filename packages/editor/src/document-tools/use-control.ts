import type { WorkspaceInspectionHandler } from '@tylina/editor-host/workspace-inspection'
import { useEffect, useRef, type MutableRefObject } from 'react'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { ExportApi, ExportDestination, WriteExportResultRequest } from '@tylina/editor-host/export'
import type { WorkspaceFileCommandHandler } from '@tylina/editor-host/workspace-file-commands'
import type { DocumentToolControlApi } from '@tylina/editor-host/tylina-mcp-control'
import { isTylinaMcpSingleFileExportFormat } from '@tylina/editor-host/tylina-mcp-control'
import {
  createWorkspacePathChild,
  createWorkspacePathKey,
  createWorkspacePathRelative
} from '@tylina/editor-host/workspace-path'
import type {
  TylinaMcpRendererRequest,
  TylinaMcpRendererResult
} from '@tylina/editor-host/tylina-mcp-control'
import {
  executeExport,
  type PresentationModelCompiler
} from '../export/execution'
import { createDefaultExportSettings } from '../export/model'
import { listenForDocumentToolRequests } from './request-listener'
import type {
  SourceEditorLanguageServiceSession
} from '../source-editor/language-service/session'

export interface TylinaMcpActiveWorkspace {
  rootPath: string
  mainFilePath: string | null
}

interface TylinaMcpRendererHandlerOptions {
  reviewEdits?(request: Extract<TylinaMcpRendererRequest, { kind: 'request-edit-review' | 'get-edit-review' }>, signal?: AbortSignal): Promise<TylinaMcpRendererResult>
  workspaceInspection?: WorkspaceInspectionHandler
  fileCommand?: WorkspaceFileCommandHandler
  presenterControl?: import('@tylina/editor-host/presenter-control').PresenterControl
  viewControl?: Pick<ReturnType<typeof import('./view-control').createViewControl>, 'read' | 'set'>
  readEditorContext?(): Promise<import('@tylina/editor-host/editor-context').TylinaEditorContext>
  activeWorkspaceRef: MutableRefObject<TylinaMcpActiveWorkspace>
  editorStateRef: MutableRefObject<{ workspace: WorkspaceState }>
  switchMainFile(filePath: string, signal?: AbortSignal): Promise<boolean>
  exportApi: ExportApi | undefined
  languageServiceSession: SourceEditorLanguageServiceSession | null
  documentIntelligence?: PresentationModelCompiler
}

export function useDocumentToolControl({
  api,
  activeWorkspace,
  editorStateRef,
  switchMainFile,
  exportApi,
  languageServiceSession,
  documentIntelligence,
  readEditorContext, viewControl, presenterControl, fileCommand, workspaceInspection, reviewEdits
}: Omit<TylinaMcpRendererHandlerOptions, 'activeWorkspaceRef'> & {
  api: DocumentToolControlApi | undefined
  activeWorkspace: TylinaMcpActiveWorkspace
}): void {
  const activeWorkspaceRef = useRef(activeWorkspace)
  activeWorkspaceRef.current = activeWorkspace
  const handlerRef = useRef(createTylinaMcpRendererRequestHandler({
    activeWorkspaceRef,
    editorStateRef,
    switchMainFile,
    exportApi,
    languageServiceSession,
    documentIntelligence,
    readEditorContext, viewControl, presenterControl, fileCommand, workspaceInspection, reviewEdits
  }))
  handlerRef.current = createTylinaMcpRendererRequestHandler({
    activeWorkspaceRef,
    editorStateRef,
    switchMainFile,
    exportApi,
    languageServiceSession,
    documentIntelligence,
    readEditorContext, viewControl, presenterControl, fileCommand, workspaceInspection, reviewEdits
  })

  useEffect(() => {
    if (!api) return
    return listenForDocumentToolRequests(api, (request, signal) => handlerRef.current(request, signal))
  }, [api])
}

export function createTylinaMcpRendererRequestHandler({
  activeWorkspaceRef,
  editorStateRef,
  switchMainFile,
  exportApi,
  languageServiceSession,
  documentIntelligence,
  readEditorContext, viewControl, presenterControl, fileCommand, workspaceInspection, reviewEdits
}: TylinaMcpRendererHandlerOptions): (
  request: TylinaMcpRendererRequest, signal?: AbortSignal
) => Promise<TylinaMcpRendererResult> {
  return async (request, signal) => {
    signal?.throwIfAborted()
    const activeWorkspace = requireActiveWorkspace(
      activeWorkspaceRef.current,
      request.workspaceIdentityPath
    )
    const currentMainFile = createMainFileRelativePath(
      resolveCurrentMainWorkspace({
        activeWorkspace,
        editorWorkspace: editorStateRef.current.workspace
      })
    )

    if (request.kind === 'request-edit-review' || request.kind === 'get-edit-review') {
      if (!reviewEdits) throw new Error('Reviewed editing is unavailable in this host')
      return reviewEdits(request, signal)
    }
    if (request.kind === 'get-workspace-snapshot') {
      if (!workspaceInspection) throw new Error('Canonical workspace inspection is unavailable in this host')
      const snapshot = await workspaceInspection(request, signal)
      signal?.throwIfAborted()
      requireActiveWorkspace(activeWorkspaceRef.current, request.workspaceIdentityPath)
      return { kind: 'get-workspace-snapshot', snapshot }
    }
    if (request.kind === 'file-command') {
      if (!fileCommand) throw new Error('File commands are unavailable in this host')
      const data = await fileCommand(request, signal)
      signal?.throwIfAborted()
      requireActiveWorkspace(activeWorkspaceRef.current, request.workspaceIdentityPath)
      return { kind: 'file-command', data }
    }
    if (request.kind === 'presenter-control') {
      if (!presenterControl) throw new Error('Presenter is unavailable in this host')
      const state = await presenterControl(request.command, signal)
      signal?.throwIfAborted()
      requireActiveWorkspace(activeWorkspaceRef.current, request.workspaceIdentityPath)
      return { kind: 'presenter-control', state }
    }
    if (request.kind === 'get-view-state' || request.kind === 'set-view') {
      if (!viewControl) throw new Error('View control is unavailable in this host')
      const state = request.kind === 'get-view-state' ? viewControl.read(activeWorkspace.rootPath) : await viewControl.set(request.change, signal, activeWorkspace.rootPath)
      signal?.throwIfAborted()
      requireActiveWorkspace(activeWorkspaceRef.current, request.workspaceIdentityPath)
      return { kind: request.kind, state }
    }
    if (request.kind === 'get-current-main-file') {
      return { kind: 'get-current-main-file', mainFile: currentMainFile }
    }
    if (request.kind === 'get-editor-context') {
      if (!readEditorContext) throw new Error('Editor context is unavailable in this host')
      const context = await readEditorContext()
      requireActiveWorkspace(activeWorkspaceRef.current, request.workspaceIdentityPath)
      return { kind: 'get-editor-context', context }
    }

    if (request.kind === 'set-main-file') {
      const requestedPath = createWorkspacePathChild({
        rootPath: activeWorkspace.rootPath,
        relativePath: request.mainFileRelativePath
      })
      if (!(await switchMainFile(requestedPath, signal))) {
        throw new Error('Tylina could not switch to the requested main file')
      }
      signal?.throwIfAborted()
      requireActiveWorkspace(activeWorkspaceRef.current, request.workspaceIdentityPath)
      const switchedMainFile = createMainFileRelativePath({
        rootPath: activeWorkspace.rootPath,
        mainFilePath: editorStateRef.current.workspace.mainFilePath
      })
      if (switchedMainFile !== request.mainFileRelativePath) {
        throw new Error('Tylina did not retain the requested main file')
      }
      activeWorkspaceRef.current = {
        rootPath: activeWorkspace.rootPath,
        mainFilePath: requestedPath
      }
      return {
        kind: 'set-main-file',
        previousMainFile: currentMainFile,
        mainFile: request.mainFileRelativePath
      }
    }

    if (!exportApi || !languageServiceSession) {
      throw new Error('Tinymist export is unavailable')
    }
    const workspace = editorStateRef.current.workspace
    requireWorkspaceMainFile({
      workspace,
      workspaceIdentityPath: request.workspaceIdentityPath,
      mainFileRelativePath: request.mainFileRelativePath
    })
    const destination: ExportDestination = isTylinaMcpSingleFileExportFormat(request.format)
      ? { kind: 'file', path: request.destinationPath }
      : { kind: 'directory', path: request.destinationPath }
    let prepared: WriteExportResultRequest | null = null
    const result = await executeExport({
      api: { ...exportApi, async writeResult(value) {
        signal?.throwIfAborted()
        requireActiveWorkspace(activeWorkspaceRef.current, request.workspaceIdentityPath)
        if (request.delivery === 'bytes') { prepared = value; return { paths: [] } }
        return exportApi.writeResult(value)
      } },
      session: languageServiceSession,
      workspace,
      settings: {
        ...createDefaultExportSettings(request.format),
        ppi: request.ppi
      },
      destination,
      reveal: false,
      signal,
      documentIntelligence
    })
    if (request.delivery === 'bytes') {
      if (!prepared) throw new Error('Tinymist did not prepare the requested export')
      return { kind: 'export-document', format: request.format, paths: [], prepared }
    }
    const paths = createExportRelativePaths({ request, paths: result.paths })
    return { kind: 'export-document', format: request.format, paths }
  }
}

function resolveCurrentMainWorkspace({
  activeWorkspace,
  editorWorkspace
}: {
  activeWorkspace: TylinaMcpActiveWorkspace
  editorWorkspace: WorkspaceState
}): TylinaMcpActiveWorkspace {
  if (
    !activeWorkspace.mainFilePath ||
    createWorkspacePathKey(activeWorkspace.rootPath) !==
      createWorkspacePathKey(editorWorkspace.rootPath)
  ) {
    return activeWorkspace
  }
  return {
    rootPath: activeWorkspace.rootPath,
    mainFilePath: editorWorkspace.mainFilePath
  }
}

function createExportRelativePaths({
  request,
  paths
}: {
  request: Extract<TylinaMcpRendererRequest, { kind: 'export-document' }>
  paths: string[]
}): string[] {
  if (paths.length === 0 || paths.length > 10_000) {
    throw new Error('Tylina returned an invalid number of exported files')
  }
  if (isTylinaMcpSingleFileExportFormat(request.format)) {
    if (
      paths.length !== 1 ||
      createWorkspacePathKey(paths[0] ?? '') !==
        createWorkspacePathKey(request.destinationPath)
    ) {
      throw new Error('Tylina exported a single file to an unexpected destination')
    }
    return [request.destinationRelativePath]
  }
  return paths.map((path) => {
    const relativePath = createWorkspacePathRelative({
      rootPath: request.destinationPath,
      path
    })
    if (!relativePath) {
      throw new Error('Tylina exported a page outside the requested directory')
    }
    return `${request.destinationRelativePath}/${relativePath}`
  })
}

function requireActiveWorkspace(
  activeWorkspace: TylinaMcpActiveWorkspace,
  expectedIdentityPath: string
): TylinaMcpActiveWorkspace {
  if (
    createWorkspacePathKey(activeWorkspace.rootPath) !==
    createWorkspacePathKey(expectedIdentityPath)
  ) {
    throw new Error('The MCP session workspace is not active in Tylina')
  }
  return activeWorkspace
}

function createMainFileRelativePath(
  workspace: TylinaMcpActiveWorkspace
): string | null {
  if (!workspace.mainFilePath) return null
  const relativePath = createWorkspacePathRelative({
    rootPath: workspace.rootPath,
    path: workspace.mainFilePath
  })
  if (!relativePath) {
    throw new Error('The active Tylina main file is outside its workspace')
  }
  return relativePath
}

function requireWorkspaceMainFile({
  workspace,
  workspaceIdentityPath,
  mainFileRelativePath
}: {
  workspace: WorkspaceState
  workspaceIdentityPath: string
  mainFileRelativePath: string
}): void {
  requireActiveWorkspace(workspace, workspaceIdentityPath)
  const currentMainFile = createMainFileRelativePath(workspace)
  if (currentMainFile !== mainFileRelativePath) {
    throw new Error('The requested main file is no longer active in Tylina')
  }
}
