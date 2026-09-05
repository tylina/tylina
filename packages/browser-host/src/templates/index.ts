import type { TemplateCatalogPackage, TemplateGalleryApi } from '@tylina/editor-host/template-gallery'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createPersistedDraftWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import { prepareTemplatePackage } from '@tylina/wasm-runtime/templates'
import { loadAsset } from '@tylina/wasm-runtime/assets'
import { createEvent } from '../events'
import { packWorkspace, unpackWorkspace } from '../workspace/archive'
import { addFiles } from '../workspace/bytes'
import { recentEntry } from '../workspace/importing'
import type { BrowserWorkspaceStore } from '../workspace/store'
import type { BrowserWorkspaceSurface } from '../workspace/surface'
import type { createBrowserLifecycle } from '../lifecycle'
import { createBrowserTemplateCatalog } from './catalog'
import { createTemplateLibrary } from './library'

export function createBrowserTemplates({ store, surface, lifecycle, canCreateWorkspace }: {
  store: BrowserWorkspaceStore
  surface: BrowserWorkspaceSurface
  lifecycle: ReturnType<typeof createBrowserLifecycle>
  canCreateWorkspace: boolean
}) {
  const baseUrl = new URL('./', document.baseURI)
  const lifetime = new AbortController()
  const catalog = createBrowserTemplateCatalog(baseUrl, lifetime.signal)
  const library = createTemplateLibrary()
  const show = createEvent<{ spec?: string } | null>()
  const prepare = async (requested: TemplateCatalogPackage, signal?: AbortSignal) => {
    const operation = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal
    operation.throwIfAborted()
    const { template, asset } = await catalog.resolve(requested)
    const contents = asset
      ? await unpackWorkspace(await loadAsset({ url: new URL(asset.archive.path, baseUrl).href,
        maxBytes: asset.archive.bytes, sha256: asset.archive.sha256, signal: operation }), operation)
      : await prepareTemplatePackage(template, operation)
    operation.throwIfAborted()
    const rootPath = createPersistedDraftWorkspaceRootPath(crypto.randomUUID())
    const workspace: PersistedWorkspaceRecord = { rootPath, rootAccess: 'memory', files: {}, resources: {},
      folders: [], mainFilePath: null, activeSourceFilePath: null }
    addFiles(workspace, rootPath, contents.files)
    const entrypoint = 'entrypoint' in contents ? contents.entrypoint : template.template.entrypoint
    const main = createWorkspacePathChild({ rootPath, relativePath: entrypoint })
    if (!workspace.files[main]) throw new Error('The template entrypoint is missing or is not UTF-8 text')
    workspace.mainFilePath = workspace.activeSourceFilePath = main
    return { template, workspace, operation }
  }
  const api: TemplateGalleryApi = {
    draftsAvailable: canCreateWorkspace, folderAction: 'download',
    async prepareForInsertion(template, signal) { return (await prepare(template, signal)).workspace },
    async markUsed(template) { library.recent((await catalog.resolve(template)).template) },
    loadCatalog: catalog.loadCatalog,
    async loadBundledCatalog() { return (await catalog.loadBundled()).map((item) => item.template) },
    async loadState() { return library.read() },
    async setFavorite(template, favorite) { return library.favorite((await catalog.resolve(template)).template, favorite) },
    async initializeAsDraft(template, signal) {
      if (!canCreateWorkspace) throw new Error('This embedding opens workspaces through its host')
      const prepared = await prepare(template, signal)
      if (!await lifecycle.save()) throw new Error('Save the current changes before opening a template')
      prepared.operation.throwIfAborted()
      const workspace = await store.create(prepared.workspace)
      library.recent(prepared.template)
      return { workspace, recentEntry: recentEntry(workspace, prepared.template.name) }
    },
    async initializeInFolder(template, signal) {
      const prepared = await prepare(template, signal)
      const bytes = await packWorkspace(prepared.workspace, prepared.operation)
      prepared.operation.throwIfAborted()
      surface.download(`${prepared.template.name}.zip`, bytes, 'application/zip')
      library.recent(prepared.template)
      return null
    }, onShowBrowser: show.subscribe
  }
  return { api, show: show.emit, library,
    dispose() { lifetime.abort(); show.clear(); library.dispose() } }
}
