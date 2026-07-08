import type { IpcMain } from 'electron'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'

import {
  TEMPLATE_GALLERY_CHANNELS,
  type TemplateCatalogPackage,
  type TemplateGalleryApi,
  type TemplateGalleryState,
  type TemplateRecentEntry
} from '../../shared/template-gallery'
import type {
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord
} from '../../shared/workspace-persistence'

export type { TemplateCatalogPackage } from '../../shared/template-gallery'

interface RawTemplateIndexEntry {
  namespace?: unknown
  name?: unknown
  version?: unknown
  authors?: unknown
  license?: unknown
  description?: unknown
  repository?: unknown
  keywords?: unknown
  categories?: unknown
  disciplines?: unknown
  updatedAt?: unknown
  template?: unknown
}

interface RawTemplateInfo {
  path?: unknown
  entrypoint?: unknown
  thumbnail?: unknown
}

interface InitTemplateResult {
  entryPath?: unknown
  entry_path?: unknown
}

export interface TemplateGalleryServiceOptions {
  templateStateFilePath?: string
  draftsDirPath?: string
  now?: () => number
  fetchPackageIndex?: () => Promise<unknown[]>
  executeTinymistCommand?: (command: string, args: unknown[]) => Promise<unknown>
  selectTemplateProjectFolder?: () => Promise<string | null>
}

export function createTemplateGalleryService({
  templateStateFilePath = '',
  draftsDirPath = '',
  now = Date.now,
  fetchPackageIndex = fetchTypstPreviewPackageIndex,
  executeTinymistCommand = async () => {
    throw new Error('Tinymist template command is unavailable')
  },
  selectTemplateProjectFolder = async () => null
}: TemplateGalleryServiceOptions = {}): TemplateGalleryApi & {
  recordTemplateRecent(template: TemplateCatalogPackage): Promise<TemplateGalleryState>
  loadMenuState(): Promise<TemplateGalleryState>
} {
  async function loadState(): Promise<TemplateGalleryState> {
    if (!templateStateFilePath) {
      return createDefaultTemplateGalleryState(now())
    }

    try {
      return normalizeTemplateGalleryState(await readFile(templateStateFilePath, 'utf8'), now())
    } catch {
      return createDefaultTemplateGalleryState(now())
    }
  }

  async function saveState(state: TemplateGalleryState): Promise<TemplateGalleryState> {
    const normalizedState = normalizeTemplateGalleryState(state, now())
    if (templateStateFilePath) {
      await writeJsonFile(templateStateFilePath, normalizedState)
    }
    return normalizedState
  }

  async function recordTemplateRecent(
    template: TemplateCatalogPackage
  ): Promise<TemplateGalleryState> {
    const state = await loadState()
    return saveState({
      ...state,
      updatedAt: now(),
      recentTemplates: mergeTemplateRecents([
        createTemplateRecentEntry(template, now()),
        ...state.recentTemplates
      ])
    })
  }

  async function loadMenuState(): Promise<TemplateGalleryState> {
    const state = await loadState()
    const knownFavoriteSpecs = new Set(state.favoriteTemplates.map((entry) => entry.spec))
    const missingFavoriteSpecs = state.favoriteTemplateSpecs.filter(
      (spec) => !knownFavoriteSpecs.has(spec)
    )
    if (missingFavoriteSpecs.length === 0) {
      return state
    }

    const catalog = await fetchPackageIndex().catch(() => null)
    if (!catalog) {
      return state
    }

    const catalogBySpec = new Map(
      createTemplateCatalog(catalog).map((template) => [template.spec, template])
    )
    const hydratedFavoriteEntries = missingFavoriteSpecs
      .map((spec) => catalogBySpec.get(spec))
      .filter((template): template is TemplateCatalogPackage => Boolean(template))
      .map((template) => createTemplateRecentEntry(template, state.updatedAt))

    if (hydratedFavoriteEntries.length === 0) {
      return state
    }

    return saveState({
      ...state,
      favoriteTemplates: mergeTemplateRecents(
        [...hydratedFavoriteEntries, ...state.favoriteTemplates],
        24
      )
    })
  }

  return {
    async loadCatalog() {
      const rawIndex = await fetchPackageIndex()
      return createTemplateCatalog(rawIndex)
    },
    loadState,
    loadMenuState,
    async setFavorite(template, isFavorite) {
      const state = await loadState()
      const favoriteSpecs = new Set(state.favoriteTemplateSpecs)
      const favoriteEntry = createTemplateRecentEntry(template, now())
      if (isFavorite) {
        favoriteSpecs.add(template.spec)
      } else {
        favoriteSpecs.delete(template.spec)
      }

      return saveState({
        ...state,
        updatedAt: now(),
        favoriteTemplateSpecs: [...favoriteSpecs].sort((left, right) =>
          left.localeCompare(right, 'en')
        ),
        favoriteTemplates: isFavorite
          ? mergeTemplateRecents([favoriteEntry, ...state.favoriteTemplates], 24)
          : state.favoriteTemplates.filter((entry) => entry.spec !== template.spec)
      })
    },
    async initializeAsDraft(template) {
      if (!draftsDirPath) {
        throw new Error('Tylina drafts directory is unavailable')
      }

      const updatedAt = now()
      const draftId = createDraftIdFromTimestamp(updatedAt)
      const draftDirPath = join(draftsDirPath, draftId)
      const draftRootPath = `/drafts/${draftId}`
      const entryPath = await initializeTemplateDirectory({
        template,
        targetDirPath: draftDirPath,
        executeTinymistCommand
      })
      const workspace = await createWorkspaceRecordFromStorageFolder({
        storageRootPath: draftDirPath,
        virtualRootPath: draftRootPath,
        mainRelativePath: entryPath
      })
      await recordTemplateRecent(template)
      return createTemplateDraftOpenResult({ workspace, updatedAt })
    },
    async initializeInFolder(template) {
      const targetDirPath = await selectTemplateProjectFolder()
      if (!targetDirPath) {
        return null
      }

      const updatedAt = now()
      const entryPath = await initializeTemplateDirectory({
        template,
        targetDirPath,
        executeTinymistCommand
      })
      const workspace = await createWorkspaceRecordFromStorageFolder({
        storageRootPath: targetDirPath,
        virtualRootPath: targetDirPath,
        mainRelativePath: entryPath
      })
      await recordTemplateRecent(template)
      return createTemplateWorkspaceOpenResult({ workspace, updatedAt })
    },
    onShowBrowser() {
      return () => undefined
    },
    recordTemplateRecent
  }
}

export function registerTemplateGalleryIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: TemplateGalleryApi & {
    recordTemplateRecent?: (template: TemplateCatalogPackage) => Promise<TemplateGalleryState>
  },
  onStateChanged: () => void | Promise<void> = () => undefined
): void {
  ipcMain.handle(TEMPLATE_GALLERY_CHANNELS.loadCatalog, () => service.loadCatalog())
  ipcMain.handle(TEMPLATE_GALLERY_CHANNELS.loadState, () => service.loadState())
  ipcMain.handle(
    TEMPLATE_GALLERY_CHANNELS.setFavorite,
    async (_event, template: unknown, isFavorite: unknown) => {
      const state = await service.setFavorite(
        normalizeTemplateCatalogPackage(template),
        Boolean(isFavorite)
      )
      await onStateChanged()
      return state
    }
  )
  ipcMain.handle(TEMPLATE_GALLERY_CHANNELS.initializeAsDraft, async (_event, template: unknown) => {
    const result = await service.initializeAsDraft(normalizeTemplateCatalogPackage(template))
    await onStateChanged()
    return result
  })
  ipcMain.handle(TEMPLATE_GALLERY_CHANNELS.initializeInFolder, async (_event, template: unknown) => {
    const result = await service.initializeInFolder(normalizeTemplateCatalogPackage(template))
    await onStateChanged()
    return result
  })
}

export function createTemplateCatalog(rawIndex: unknown[]): TemplateCatalogPackage[] {
  const latestByName = new Map<string, TemplateCatalogPackage>()
  for (const rawEntry of rawIndex) {
    const entry = normalizeTemplateCatalogPackageFromIndex(rawEntry)
    if (!entry) {
      continue
    }

    const existingEntry = latestByName.get(entry.name)
    if (!existingEntry || compareVersion(entry.version, existingEntry.version) > 0) {
      latestByName.set(entry.name, entry)
    }
  }

  return [...latestByName.values()].sort((left, right) => left.name.localeCompare(right.name, 'en'))
}

async function initializeTemplateDirectory({
  template,
  targetDirPath,
  executeTinymistCommand
}: {
  template: TemplateCatalogPackage
  targetDirPath: string
  executeTinymistCommand: (command: string, args: unknown[]) => Promise<unknown>
}): Promise<string> {
  const result = (await executeTinymistCommand('tinymist.doInitTemplate', [
    template.spec,
    targetDirPath
  ])) as InitTemplateResult | null
  const entryPath = asString(result?.entryPath) ?? asString(result?.entry_path)
  return normalizeRelativePath(entryPath ?? template.template.entrypoint)
}

async function fetchTypstPreviewPackageIndex(): Promise<unknown[]> {
  const response = await fetch('https://packages.typst.org/preview/index.json')
  if (!response.ok) {
    throw new Error(`Failed to fetch Typst package index: ${response.status}`)
  }
  const value = (await response.json()) as unknown
  return Array.isArray(value) ? value : []
}

function normalizeTemplateCatalogPackageFromIndex(
  value: unknown
): TemplateCatalogPackage | null {
  if (!isRecord(value)) {
    return null
  }
  const raw = value as RawTemplateIndexEntry
  const name = asString(raw.name)
  const version = asString(raw.version)
  const template = normalizeTemplateInfo(raw.template)
  if (!name || !version || !template) {
    return null
  }
  const namespace = asString(raw.namespace) ?? 'preview'

  return {
    spec: `@${namespace}/${name}:${version}`,
    namespace,
    name,
    version,
    authors: asStringArray(raw.authors),
    license: asString(raw.license) ?? '',
    description: asString(raw.description) ?? '',
    repository: asString(raw.repository) ?? '',
    keywords: asStringArray(raw.keywords),
    categories: asStringArray(raw.categories),
    disciplines: asStringArray(raw.disciplines),
    updatedAt: asFiniteNumber(raw.updatedAt),
    template,
    thumbnailUrl: `https://packages.typst.org/${namespace}/thumbnails/${name}-${version}-small.webp`
  }
}

function normalizeTemplateCatalogPackage(value: unknown): TemplateCatalogPackage {
  if (!isRecord(value)) {
    throw new Error('Invalid template package')
  }
  const template = normalizeTemplateInfo(value.template)
  const spec = asString(value.spec)
  const namespace = asString(value.namespace) ?? 'preview'
  const name = asString(value.name)
  const version = asString(value.version)
  if (!spec || !name || !version || !template) {
    throw new Error('Invalid template package')
  }

  return {
    spec,
    namespace,
    name,
    version,
    authors: asStringArray(value.authors),
    license: asString(value.license) ?? '',
    description: asString(value.description) ?? '',
    repository: asString(value.repository) ?? '',
    keywords: asStringArray(value.keywords),
    categories: asStringArray(value.categories),
    disciplines: asStringArray(value.disciplines),
    updatedAt: asFiniteNumber(value.updatedAt),
    template,
    thumbnailUrl: asNullableString(value.thumbnailUrl)
  }
}

function normalizeTemplateInfo(value: unknown): TemplateCatalogPackage['template'] | null {
  if (!isRecord(value)) {
    return null
  }
  const raw = value as RawTemplateInfo
  const path = asString(raw.path)
  const entrypoint = asString(raw.entrypoint)
  if (!path || !entrypoint) {
    return null
  }
  return {
    path,
    entrypoint,
    thumbnail: asNullableString(raw.thumbnail)
  }
}

function normalizeTemplateGalleryState(
  value: string | TemplateGalleryState,
  fallbackUpdatedAt: number
): TemplateGalleryState {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value
  if (!isRecord(parsed) || parsed.version !== 1) {
    return createDefaultTemplateGalleryState(fallbackUpdatedAt)
  }

  return {
    version: 1,
    updatedAt: asFiniteNumber(parsed.updatedAt) ?? fallbackUpdatedAt,
    favoriteTemplateSpecs: asStringArray(parsed.favoriteTemplateSpecs).sort((left, right) =>
      left.localeCompare(right, 'en')
    ),
    favoriteTemplates: mergeTemplateRecents(
      asArray(parsed.favoriteTemplates)
        .map(normalizeTemplateRecentEntry)
        .filter((entry): entry is TemplateRecentEntry => Boolean(entry)),
      24
    ),
    recentTemplates: asArray(parsed.recentTemplates)
      .map(normalizeTemplateRecentEntry)
      .filter((entry): entry is TemplateRecentEntry => Boolean(entry))
      .sort(
        (left, right) =>
          right.updatedAt - left.updatedAt || left.name.localeCompare(right.name, 'en')
      )
      .slice(0, 8)
  }
}

function createDefaultTemplateGalleryState(updatedAt: number): TemplateGalleryState {
  return {
    version: 1,
    updatedAt,
    favoriteTemplateSpecs: [],
    favoriteTemplates: [],
    recentTemplates: []
  }
}

function normalizeTemplateRecentEntry(value: unknown): TemplateRecentEntry | null {
  if (!isRecord(value)) {
    return null
  }
  const spec = asString(value.spec)
  const name = asString(value.name)
  const version = asString(value.version)
  if (!spec || !name || !version) {
    return null
  }
  return {
    spec,
    name,
    version,
    description: asString(value.description) ?? '',
    categories: asStringArray(value.categories),
    thumbnailUrl: asNullableString(value.thumbnailUrl),
    updatedAt: asFiniteNumber(value.updatedAt) ?? 0
  }
}

function createTemplateRecentEntry(
  template: TemplateCatalogPackage,
  updatedAt: number
): TemplateRecentEntry {
  return {
    spec: template.spec,
    name: template.name,
    version: template.version,
    description: template.description,
    categories: template.categories,
    thumbnailUrl: template.thumbnailUrl,
    updatedAt
  }
}

function mergeTemplateRecents(entries: TemplateRecentEntry[], limit = 8): TemplateRecentEntry[] {
  const bySpec = new Map<string, TemplateRecentEntry>()
  for (const entry of entries) {
    const existingEntry = bySpec.get(entry.spec)
    if (!existingEntry || existingEntry.updatedAt < entry.updatedAt) {
      bySpec.set(entry.spec, entry)
    }
  }

  return [...bySpec.values()]
    .sort(
      (left, right) =>
        right.updatedAt - left.updatedAt || left.name.localeCompare(right.name, 'en')
    )
    .slice(0, limit)
}

function createTemplateDraftOpenResult({
  workspace,
  updatedAt
}: {
  workspace: PersistedWorkspaceRecord
  updatedAt: number
}): PersistedWorkspaceOpenResult {
  return {
    workspace,
    recentEntry: {
      kind: 'untitled',
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath,
      label: 'Untitled',
      contentSummary: createTypstSourceSummary(
        workspace.mainFilePath ? workspace.files[workspace.mainFilePath]?.contents : undefined
      ),
      updatedAt
    }
  }
}

function createTemplateWorkspaceOpenResult({
  workspace,
  updatedAt
}: {
  workspace: PersistedWorkspaceRecord
  updatedAt: number
}): PersistedWorkspaceOpenResult {
  return {
    workspace,
    recentEntry: {
      kind: 'workspace',
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath,
      label: basename(workspace.rootPath),
      updatedAt
    }
  }
}

async function createWorkspaceRecordFromStorageFolder({
  storageRootPath,
  virtualRootPath,
  mainRelativePath
}: {
  storageRootPath: string
  virtualRootPath: string
  mainRelativePath: string
}): Promise<PersistedWorkspaceRecord> {
  const entries = await scanStorageFolder(storageRootPath)
  const files: PersistedWorkspaceRecord['files'] = {}
  const resources: PersistedWorkspaceRecord['resources'] = {}
  for (const entry of entries) {
    const virtualPath = createVirtualPath(virtualRootPath, entry.relativePath)
    if (entry.relativePath.endsWith('.typ')) {
      files[virtualPath] = {
        path: virtualPath,
        contents: await readFile(entry.storagePath, 'utf8')
      }
      continue
    }

    const resourceKind = createWorkspaceResourceKind(entry.relativePath)
    if (!resourceKind) {
      continue
    }
    resources[virtualPath] = {
      path: virtualPath,
      kind: resourceKind,
      contentsBase64: (await readFile(entry.storagePath)).toString('base64')
    }
  }

  const mainFilePath = createVirtualPath(virtualRootPath, mainRelativePath)
  if (!files[mainFilePath]) {
    throw new Error(`Template entrypoint was not initialized: ${mainRelativePath}`)
  }

  return {
    rootPath: virtualRootPath,
    mainFilePath,
    activeSourceFilePath: mainFilePath,
    files,
    resources
  }
}

interface StorageFolderEntry {
  storagePath: string
  relativePath: string
}

async function scanStorageFolder(rootPath: string): Promise<StorageFolderEntry[]> {
  const entries: StorageFolderEntry[] = []
  await scanStorageFolderInto({ rootPath, relativeParts: [], entries })
  return entries.sort((left, right) => left.relativePath.localeCompare(right.relativePath, 'en'))
}

async function scanStorageFolderInto({
  rootPath,
  relativeParts,
  entries
}: {
  rootPath: string
  relativeParts: string[]
  entries: StorageFolderEntry[]
}): Promise<void> {
  const currentPath = join(rootPath, ...relativeParts)
  const directoryEntries = await readdir(currentPath, { withFileTypes: true })
  for (const entry of directoryEntries.sort((left, right) =>
    left.name.localeCompare(right.name, 'en')
  )) {
    if (entry.name.startsWith('.') || entry.name.endsWith('.tmp')) {
      continue
    }

    const nextRelativeParts = [...relativeParts, entry.name]
    if (entry.isDirectory()) {
      await scanStorageFolderInto({ rootPath, relativeParts: nextRelativeParts, entries })
      continue
    }

    if (!entry.isFile()) {
      continue
    }

    entries.push({
      storagePath: join(rootPath, ...nextRelativeParts),
      relativePath: nextRelativeParts.join('/')
    })
  }
}

function createWorkspaceResourceKind(
  path: string
): PersistedWorkspaceRecord['resources'][string]['kind'] | null {
  const extension = extname(path).toLowerCase()
  if (
    extension === '.svg' ||
    extension === '.png' ||
    extension === '.jpg' ||
    extension === '.jpeg' ||
    extension === '.gif' ||
    extension === '.webp'
  ) {
    return 'image'
  }
  if (extension === '.bib') {
    return 'bibliography'
  }
  if (
    extension === '.csv' ||
    extension === '.json' ||
    extension === '.toml' ||
    extension === '.yaml' ||
    extension === '.yml'
  ) {
    return 'data'
  }
  if (
    extension === '.ttf' ||
    extension === '.otf' ||
    extension === '.woff' ||
    extension === '.woff2'
  ) {
    return 'font'
  }
  return null
}

async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporaryPath = `${path}.tmp`
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporaryPath, path)
}

function createVirtualPath(rootPath: string, relativePath: string): string {
  const normalizedRootPath = normalizePath(rootPath)
  const normalizedRelativePath = normalizeRelativePath(relativePath)
  return `${normalizedRootPath}/${normalizedRelativePath}`
}

function normalizePath(path: string): string {
  return path.replace(/\\/gu, '/').replace(/\/+$/u, '') || '/'
}

function normalizeRelativePath(path: string): string {
  return normalizePath(path).replace(/^\/+/u, '')
}

function createDraftIdFromTimestamp(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (value: number): string => String(value).padStart(2, '0')

  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours()
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

function compareVersion(left: string, right: string): number {
  const leftParts = left.split('.').map((part) => Number(part))
  const rightParts = right.split('.').map((part) => Number(part))
  const length = Math.max(leftParts.length, rightParts.length)
  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0)
    if (difference !== 0) {
      return difference
    }
  }
  return left.localeCompare(right, 'en')
}

function createTypstSourceSummary(source: string | undefined): string | null {
  if (!source) {
    return null
  }

  const firstContentLine = source
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith('//'))
  if (!firstContentLine) {
    return null
  }

  const heading = firstContentLine.match(/^=+\s+(.+)$/u)
  return (heading ? heading[1].trim() : firstContentLine).slice(0, 80)
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
