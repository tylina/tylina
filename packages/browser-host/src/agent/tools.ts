import type { TylinaMcpRendererRequest, TylinaMcpRendererResult } from '@tylina/editor-host/tylina-mcp-control'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { createTylinaMcpToolService } from '@tylina/agent-tools/tools'
import { createMemoryMcpWorkspaceSnapshot } from '@tylina/agent-tools/memory-snapshot'
import { createTylinaToolRegistry } from '@tylina/agent-tools/catalog'
import { createTylinaCommandRegistry } from '@tylina/agent-tools/commands'
import { createAgentWorkspace } from './workspace'
import { createAgentExport } from './export'
import { registerCanonicalFileTools } from '@tylina/agent-harness/file-tools'
import { createAgentTemplateTools } from './templates'
import type { BrowserAgentOptions } from './index'
import { ingestSourceDocumentOffMainThread } from '@tylina/document-formats/ingestion-worker'
import { createSkillResourceReader } from '@tylina/agent-tools/skills'
import { createBrowserAgentCompileGate } from './compile-gate'

/** The HTTP Agent and embedding hosts operate on the same current source and transactions. */
export function createBrowserWorkspaceTools(options: BrowserAgentOptions & {
  control(request: TylinaMcpRendererRequest, signal?: AbortSignal): Promise<TylinaMcpRendererResult>
}, rootPath: string, signal: AbortSignal,
mutated: (kind: 'document' | 'artifact') => void = () => undefined) {
  signal.throwIfAborted()
  const files = createAgentWorkspace(rootPath, options.store, options.lifecycle, options.resolveFiles, options.resolveDirectory)
  const managedSkillReader = createSkillResourceReader({
    async read(path, limit) {
      const bytes = await options.managedSkills.readResource(rootPath, path)
      if (bytes.length > limit) throw new Error('The managed Skill resource exceeds its read limit')
      return bytes
    }
  })
  const readSkillResource: import('@tylina/agent-tools/skills').ReadTylinaMcpSkillResource =
    async (request, requestSignal) => {
      const reader = request.path.startsWith('user/') || request.path.startsWith('workspace/')
        ? managedSkillReader
        : options.readSkillResource
      return requestSignal ? reader(request, requestSignal) : reader(request)
    }
  const fileCommand = async (
    request: import('@tylina/editor-host/workspace-file-commands').WorkspaceFileCommand,
    requestSignal?: AbortSignal
  ) => {
    const combined = requestSignal ? AbortSignal.any([signal, requestSignal]) : signal
    combined.throwIfAborted()
    const result = await options.control({ ...request,
      requestId: crypto.randomUUID(), workspaceIdentityPath: rootPath }, combined)
    if (result.kind !== 'file-command') throw new Error('The editor returned an invalid file receipt')
    return result.data
  }
  const publishFileCommand: typeof fileCommand = async (request, requestSignal) => {
    const data = await fileCommand(request, requestSignal)
    if (data.applied === true) mutated('document')
    return data
  }
  const documentTools = createTylinaMcpToolService({ rootPath, mainFilePath: files.snapshot().mainFilePath,
    intelligence: options.intelligence, readSkillResource,
    loadPackageCatalog: options.packages.loadCatalog,
    inspectPackage: options.packages.inspectPackage,
    pdfOcrRuntimeAssets: options.pdfOcrRuntimeAssets,
    sourceDocumentIngestion: ingestSourceDocumentOffMainThread,
    async loadSnapshot(request) {
      const combined = request.signal ? AbortSignal.any([signal, request.signal]) : signal
      combined.throwIfAborted()
      for (const path of new Set([
        request.mainFilePath,
        request.materializedSourceFilePath,
        request.materializedResourceFilePath
      ])) if (path) {
        const file = createWorkspacePathRelative({ rootPath, path })
        if (!file) throw new Error('The requested source is not a workspace file')
        await files.read(file, combined)
      }
      combined.throwIfAborted()
      const identity = files.sourceIdentity()
      const snapshot = await createMemoryMcpWorkspaceSnapshot(files.snapshot(), request)
      return {
        ...snapshot,
        ...(identity ? { sourceRevision: identity.sourceRevision } : {})
      }
    },
    appControl: {
      async fileCommand(request, requestSignal) {
        return publishFileCommand(request, requestSignal)
      },
      async presenterControl(command, requestSignal) {
        const combined = requestSignal ? AbortSignal.any([signal, requestSignal]) : signal
        combined.throwIfAborted()
        const result = await options.control({ kind: 'presenter-control', command, requestId: crypto.randomUUID(), workspaceIdentityPath: rootPath }, combined)
        combined.throwIfAborted()
        if (result.kind !== 'presenter-control') throw new Error('The editor returned an invalid presenter result')
        return result
      },
      async getViewState(requestSignal) {
        const combined = requestSignal ? AbortSignal.any([signal, requestSignal]) : signal
        combined.throwIfAborted()
        const result = await options.control({ kind: 'get-view-state', requestId: crypto.randomUUID(), workspaceIdentityPath: rootPath }, combined)
        combined.throwIfAborted()
        if (result.kind !== 'get-view-state') throw new Error('The editor returned an invalid view state')
        return result
      },
      async setView(change, requestSignal) {
        const combined = requestSignal ? AbortSignal.any([signal, requestSignal]) : signal
        combined.throwIfAborted()
        const result = await options.control({ kind: 'set-view', change, requestId: crypto.randomUUID(), workspaceIdentityPath: rootPath }, combined)
        combined.throwIfAborted()
        if (result.kind !== 'set-view') throw new Error('The editor returned an invalid view result')
        return result
      },
      async getEditorContext(requestSignal) {
        const combined = requestSignal ? AbortSignal.any([signal, requestSignal]) : signal
        combined.throwIfAborted()
        const result = await options.control({ kind: 'get-editor-context', requestId: crypto.randomUUID(), workspaceIdentityPath: rootPath }, combined)
        combined.throwIfAborted()
        if (result.kind !== 'get-editor-context') throw new Error('The editor returned an invalid context result')
        return result
      },
      ...createAgentTemplateTools(options.templates, files, signal, mutated),
      async getCurrentMainFile() {
        const current = files.snapshot()
        return { kind: 'get-current-main-file', mainFile: current.mainFilePath ? createWorkspacePathRelative({ rootPath, path: current.mainFilePath }) : null }
      },
      async setMainFile({ mainFile }, requestSignal) {
        const combined = requestSignal ? AbortSignal.any([signal, requestSignal]) : signal
        combined.throwIfAborted()
        const result = await options.control({ kind: 'set-main-file', requestId: crypto.randomUUID(), workspaceIdentityPath: rootPath, mainFileRelativePath: mainFile }, combined)
        combined.throwIfAborted()
        if (result.kind !== 'set-main-file') throw new Error('The editor returned an invalid main-file result')
        if (result.previousMainFile !== result.mainFile) mutated('document')
        return result
      },
      async exportDocument(request, requestSignal) {
        const combined = requestSignal ? AbortSignal.any([signal, requestSignal]) : signal
        const result = await createAgentExport(files, options.control, combined)(request)
        mutated('artifact')
        return result
      }
    }
  })
  const operations = createTylinaToolRegistry(documentTools)
  const registry = createTylinaCommandRegistry(
    operations.definitions(),
    operations.call.bind(operations),
    {
      listBundledSkills: options.listSkillResources,
      listSkills: async () => (await options.managedSkills.listActive(rootPath)).map((skill) => ({
        id: skill.id,
        scope: skill.scope,
        path: `${skill.scope}/${skill.id}/SKILL.md`,
        description: skill.description
      }))
    }
  )
  registerCanonicalFileTools(registry, publishFileCommand, {
    validateMutation: createBrowserAgentCompileGate({
      rootPath,
      workspace: files,
      intelligence: options.intelligence
    })
  })
  return { registry, operations, documentTools, files, dispose: () => documentTools.dispose() }
}
