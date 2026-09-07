import type {
  WorkspacePersistenceApi, PersistedWorkspaceRecord, PersistedWorkspaceOpenResult,
  WorkspacePastedImageWriteResult, WorkspaceRichPasteImageImportResult
} from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathBasename, createWorkspacePathParent } from '@tylina/editor-host/workspace-path'
import { imageMimeTypeForFileName, preferredExtensionForImageMimeType } from '@tylina/editor-host/image-types'
import { BrowserWorkspaceStore } from './store'
import type { BrowserWorkspaceSurface } from './surface'
import { childPath, entryExists, ensureParents, moveEntry, removeEntry, rebaseWorkspace, requireWorkspacePath, containsPath } from './model'
import { addFiles, decodeBase64, encodeBase64, readFiles, FILE_SIZE_LIMIT, type ImportedFile } from './bytes'
import { packWorkspace } from './archive'
import { importWorkspace, recentEntry } from './importing'
import { translateBrowser } from '../locale'
import type { createWorkspaceMaterializer } from './materialization'

export function createBrowserWorkspacePersistence(
  store: BrowserWorkspaceStore, surface: BrowserWorkspaceSurface,
  validateFontFiles?: (files: ImportedFile[]) => Promise<void>,
  materialize: ReturnType<typeof createWorkspaceMaterializer> = async (workspace) => workspace
): WorkspacePersistenceApi {
  const read = async (rootPath: string) => {
    const workspace = await store.read(rootPath)
    if (!workspace) throw new Error('The workspace no longer exists in this browser')
    return workspace
  }
  const choose = async (directory = false, accept?: string): Promise<PersistedWorkspaceOpenResult | null> => {
    const files = await surface.chooseFiles({ directory, accept })
    if (!files) return null
    const result = await importWorkspace(files)
    await store.create(result.workspace)
    return result
  }
  const api: WorkspacePersistenceApi = {
    loadSession: () => store.loadSession(),
    saveSession: (request) => store.saveSession(request),
    saveWorkspace: (request) => store.saveWorkspace(request),
    async saveWorkspaceAs({ workspace, suggestedName }) {
      const name = await surface.promptName({
        title: translateBrowser('copyTitle'), description: translateBrowser('copyDescription'),
        initialValue: suggestedName
      })
      if (!name) return { status: 'cancelled' }
      const loaded = await materialize(workspace)
      const copy = rebaseWorkspace({ ...loaded, ...workspace,
        files: { ...loaded.files, ...workspace.files }, resources: { ...loaded.resources, ...workspace.resources } },
      `/workspaces/${crypto.randomUUID()}`)
      await store.create(copy)
      return { status: 'saved', result: { workspace: copy, recentEntry: recentEntry(copy, name) } }
    },
    openWorkspaceItem: () => choose(false, '.typ,.zip'),
    openTypstFile: () => choose(false, '.typ,.zip'),
    openWorkspaceFolder: () => choose(true),
    async openTypstPath(path) {
      const session = await store.database.readSession()
      const entry = session?.recentEntries.find((entry) => containsPath(entry.rootPath, path))
      if (!entry) return null
      const workspace = await materialize(await read(entry.rootPath), path)
      if (!workspace.files[path]) return null
      workspace.mainFilePath = path
      workspace.activeSourceFilePath = path
      return { workspace, recentEntry: { ...entry, mainFilePath: path, updatedAt: Date.now() } }
    },
    async openRecentEntry(entry) {
      const workspace = await store.read(entry.rootPath)
      return workspace ? { workspace, recentEntry: { ...entry, mainFilePath: workspace.mainFilePath, updatedAt: Date.now() } } : null
    },
    deleteRecentEntry: (entry, options) => store.deleteRecent(entry, options),
    async renameRecentEntry({ entry, name }) { return { entry: await store.renameRecent(entry, name), pathMove: null } },
    async createWorkspaceEntry(request) {
      return store.mutate(request.rootPath, (workspace) => {
        const path = childPath(workspace, request.parentPath, request.name)
        if (entryExists(workspace, path)) throw new Error('A file or folder already has that name')
        ensureParents(workspace, path)
        if (request.kind === 'folder') workspace.folders = [...workspace.folders ?? [], path]
        else workspace.files[path] = { path, contents: '' }
        workspace.mainFilePath = request.currentMainFilePath
        workspace.filePaths = [...new Set([...workspace.filePaths ?? [], ...Object.keys(workspace.files), ...Object.keys(workspace.resources)])].sort()
        return workspace
      })
    },
    async renameWorkspaceEntry(request) {
      await materialize(await read(request.rootPath), request.path)
      let destination = ''
      const workspace = await store.mutate(request.rootPath, (workspace) => {
        destination = childPath(workspace, createWorkspacePathParent(request.path), request.name)
        workspace.mainFilePath = request.currentMainFilePath
        return moveEntry(workspace, request.path, destination)
      })
      return { workspace, pathMove: { fromPath: request.path, toPath: destination } }
    },
    async moveWorkspaceEntry(request) {
      await materialize(await read(request.rootPath), request.path)
      let destination = ''
      const workspace = await store.mutate(request.rootPath, (workspace) => {
        destination = childPath(workspace, request.targetParentPath, createWorkspacePathBasename(request.path))
        workspace.mainFilePath = request.currentMainFilePath
        return moveEntry(workspace, request.path, destination)
      })
      return { workspace, pathMove: { fromPath: request.path, toPath: destination } }
    },
    async importWorkspaceEntries(request) {
      // These are host-owned workspace paths. Browser File objects use importWorkspaceFiles.
      return store.mutate(request.rootPath, (workspace) => {
        const snapshot = structuredClone(workspace)
        for (const sourcePath of request.sourcePaths) {
          requireWorkspacePath(snapshot, sourcePath)
          if (!entryExists(snapshot, sourcePath)) throw new Error('The source file no longer exists')
          const destination = childPath(workspace, request.targetParentPath, createWorkspacePathBasename(sourcePath))
          if (entryExists(workspace, destination)) throw new Error('The import destination already exists')
          const prefix = createWorkspacePathBasename(sourcePath)
          const files = [...Object.values(snapshot.files).map((file) => ({ path: file.path, bytes: new TextEncoder().encode(file.contents) })),
            ...Object.values(snapshot.resources).map((file) => ({ path: file.path, bytes: decodeBase64(file.contentsBase64!) }))]
            .filter((file) => containsPath(sourcePath, file.path))
            .map(({ path, bytes }) => ({ path: path === sourcePath ? prefix : `${prefix}/${requireWorkspacePath({ ...snapshot, rootPath: sourcePath }, path)}`, bytes }))
          addFiles(workspace, request.targetParentPath, files)
        }
        return workspace
      })
    },
    async importWorkspaceFiles(request) {
      const files = await readFiles(request.files)
      if (request.resourceKind === 'font') {
        if (!validateFontFiles) throw new Error('Font validation is unavailable')
        await validateFontFiles(files)
      }
      return store.mutate(request.rootPath, (workspace) => {
        addFiles(workspace, request.targetParentPath, files)
        workspace.mainFilePath = request.currentMainFilePath
        return workspace
      })
    },
    async deleteWorkspaceEntry(request) {
      await materialize(await read(request.rootPath), request.path)
      return store.mutate(request.rootPath, (workspace) => {
        workspace.mainFilePath = request.currentMainFilePath
        return removeEntry(workspace, request.path)
      })
    },
    async writePastedWorkspaceImage(request) {
      const extension = preferredExtensionForImageMimeType(request.mimeType)
      if (!extension) throw new Error('Unsupported clipboard image type')
      const bytes = decodeBase64(request.contentsBase64)
      if (!bytes.length || bytes.length > 32 * 1024 * 1024) throw new Error('Clipboard images must be between 1 byte and 32 MB')
      let result: WorkspacePastedImageWriteResult | undefined
      await store.mutate(request.rootPath, (workspace) => {
        requireWorkspacePath(workspace, request.sourceFilePath)
        const parentPath = createWorkspacePathParent(request.sourceFilePath)
        const relativePath = `assets/image-${crypto.randomUUID()}${extension}`
        const path = childPath(workspace, parentPath, relativePath)
        ensureParents(workspace, path)
        const resource = { path, kind: 'image' as const, contentsBase64: encodeBase64(bytes) }
        workspace.resources[path] = resource
        workspace.filePaths = [...new Set([...workspace.filePaths ?? [], ...Object.keys(workspace.files), ...Object.keys(workspace.resources)])].sort()
        result = { resource, relativePath }
        return workspace
      })
      return result!
    },
    async discardPastedWorkspaceImage(request) {
      await store.mutate(request.rootPath, (workspace) => {
        requireWorkspacePath(workspace, request.resourcePath)
        if (workspace.resources[request.resourcePath]?.contentsBase64 !== request.contentsBase64) return workspace
        return removeEntry(workspace, request.resourcePath)
      })
    },
    async importRichPasteImages(request) {
      const images: WorkspaceRichPasteImageImportResult[] = []
      for (const image of request.images.slice(0, 64)) {
        let url: URL
        try { url = new URL(image.url) } catch { images.push({ id: image.id, status: 'skipped', reason: 'invalid-url' }); continue }
        if (!['https:', 'http:', 'data:'].includes(url.protocol)) {
          images.push({ id: image.id, status: 'skipped', reason: 'unsupported-protocol' }); continue
        }
        try {
          const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(20_000) })
          if (!response.ok) throw new Error('Image download failed')
          const mimeType = response.headers.get('content-type')?.split(';')[0] ?? ''
          if (!preferredExtensionForImageMimeType(mimeType)) {
            await response.body?.cancel()
            images.push({ id: image.id, status: 'skipped', reason: 'unsupported-type' }); continue
          }
          const bytes = await boundedImageBytes(response)
          if (!bytes) { images.push({ id: image.id, status: 'skipped', reason: 'too-large' }); continue }
          const result = await api.writePastedWorkspaceImage({ ...request, mimeType, contentsBase64: encodeBase64(bytes) })
          images.push({ id: image.id, status: 'written', ...result })
        } catch { images.push({ id: image.id, status: 'skipped', reason: 'download-failed' }) }
      }
      for (const image of request.images.slice(64)) images.push({ id: image.id, status: 'skipped', reason: 'too-large' })
      return { images }
    },
    async showWorkspacePathInfo({ rootPath, path }) {
      let workspace = await read(rootPath)
      if (workspace.filePaths?.includes(path)) workspace = await materialize(workspace, path)
      const relative = requireWorkspacePath(workspace, path)
      const file = workspace.files[path]
      const resource = workspace.resources[path]
      const bytes = file ? new TextEncoder().encode(file.contents).length : resource?.contentsBase64 ? decodeBase64(resource.contentsBase64).length : null
      await surface.showInfo(createWorkspacePathBasename(path), `${relative || '/'}\n${bytes === null ? translateBrowser('folder') : `${bytes.toLocaleString()} ${translateBrowser('bytes')}`}\n${translateBrowser('saved')}`)
    },
    async openWorkspacePath({ rootPath, path }) {
      const workspace = await materialize(await read(rootPath), path)
      requireWorkspacePath(workspace, path)
      const file = workspace.files[path]
      const resource = workspace.resources[path]
      if (file || resource) {
        surface.download(createWorkspacePathBasename(path), file ? new TextEncoder().encode(file.contents) : decodeBase64(resource.contentsBase64!),
          file ? 'text/plain;charset=utf-8' : imageMimeTypeForFileName(path) ?? 'application/octet-stream')
      } else if (path === rootPath || workspace.folders?.includes(path)) {
        const folder: PersistedWorkspaceRecord = { ...workspace, rootPath: path,
          mainFilePath: null, activeSourceFilePath: null,
          filePaths: workspace.filePaths?.filter((candidate) => containsPath(path, candidate)),
          files: Object.fromEntries(Object.entries(workspace.files).filter(([candidate]) => containsPath(path, candidate))),
          resources: Object.fromEntries(Object.entries(workspace.resources).filter(([candidate]) => containsPath(path, candidate))),
          folders: workspace.folders?.filter((candidate) => candidate !== path && containsPath(path, candidate)) }
        surface.download(`${createWorkspacePathBasename(path)}.zip`, await packWorkspace(folder), 'application/zip')
      } else throw new Error('The file no longer exists')
    },
    async copyWorkspacePath({ rootPath, path }) { await navigator.clipboard.writeText(requireWorkspacePath(await read(rootPath), path) || '/') },
    async copyWorkspaceText(text) { await navigator.clipboard.writeText(text) },
    async refreshWorkspaceFolder({ rootPath, currentMainFilePath }) {
      const workspace = await store.read(rootPath)
      if (!workspace) return { status: 'unavailable' }
      if (currentMainFilePath && !workspace.files[currentMainFilePath]) return { status: 'main-missing', mainFilePath: currentMainFilePath }
      workspace.mainFilePath = currentMainFilePath
      return { status: 'available', workspace }
    },
    async restoreWorkspaceMainFile({ workspace }) {
      const mainFilePath = workspace.mainFilePath
      if (!mainFilePath || !workspace.files[mainFilePath]) throw new Error('There is no main file to restore')
      const current = await read(workspace.rootPath)
      if (entryExists(current, mainFilePath)) return { status: 'conflict', paths: [mainFilePath] }
      try {
        const restored = await store.mutate(workspace.rootPath, (record) => {
          if (entryExists(record, mainFilePath)) throw new Error('The main file was restored by another tab')
          record.files[mainFilePath] = { ...workspace.files[mainFilePath] }
          record.mainFilePath = mainFilePath
          ensureParents(record, mainFilePath)
          return record
        })
        return { status: 'restored', workspace: restored }
      } catch { return { status: 'conflict', paths: [mainFilePath] } }
    },
    async readWorkspaceTextFile({ rootPath, path }) {
      const workspace = await read(rootPath)
      requireWorkspacePath(workspace, path)
      return workspace.files[path] ?? null
    },
    async setWorkspaceFolderWatch(rootPath) { store.watch(rootPath) },
    onWorkspaceFolderChanged: (handler) => store.subscribe(handler)
  }
  return api
}

async function boundedImageBytes(response: Response): Promise<Uint8Array | null> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('The downloaded image is empty')
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > Math.min(FILE_SIZE_LIMIT, 32 * 1024 * 1024)) { await reader.cancel(); return null }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  return bytes
}
