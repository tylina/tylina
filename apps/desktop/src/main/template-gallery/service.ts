import type { IpcMain } from 'electron'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import {
  TEMPLATE_GALLERY_CHANNELS,
  templateCatalogSourceRank,
  type TemplateCatalogPackage,
  type TemplateGalleryApi,
  type TemplateGalleryState
} from '@tylina/editor-host/template-gallery'
import type {
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord
} from '@tylina/editor-host/workspace-persistence'
import { createDraftWorkspaceId, createPersistedDraftWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'
import { createTemplateCatalog, normalizeTemplateCatalogPackage } from '@tylina/templates/catalog'
import { fetchTypstPreviewPackageIndex } from '@tylina/templates/node/package-index'
import {
  createDefaultTemplateGalleryState,
  createTemplateRecentEntry,
  mergeTemplateRecents,
  normalizeTemplateGalleryState
} from '@tylina/templates/state'
import { createWorkspaceRecordFromStorageFolder } from './storage-folder'
import { prepareTemplateWorkspace } from './prepare-workspace'
import type { ResolveTemplatePackage } from '@tylina/templates/node/package-scaffold'

export type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'

export type InitializeTemplatePackage = (
  template: TemplateCatalogPackage,
  targetDirPath: string
) => Promise<string>

export interface TemplateGalleryServiceOptions {
  templateStateFilePath?: string
  draftsDirPath?: string
  now?: () => number
  fetchPackageIndex?: () => Promise<unknown[]>
  loadCatalog?: () => Promise<TemplateCatalogPackage[]>
  loadBundledCatalog?: () => Promise<TemplateCatalogPackage[]>
  initializeTemplatePackage?: InitializeTemplatePackage
  resolveTemplatePackage?: ResolveTemplatePackage
  selectTemplateProjectFolder?: () => Promise<string | null>
}

export function createTemplateGalleryService({
  templateStateFilePath = '',
  draftsDirPath = '',
  now = Date.now,
  fetchPackageIndex = fetchTypstPreviewPackageIndex,
  loadCatalog: loadSharedCatalog,
  loadBundledCatalog = async () => [],
  resolveTemplatePackage,
  initializeTemplatePackage = async () => {
    throw new Error('Tinymist template initialization is unavailable')
  },
  selectTemplateProjectFolder = async () => null
}: TemplateGalleryServiceOptions = {}): TemplateGalleryApi & {
  recordTemplateRecent(template: TemplateCatalogPackage): Promise<TemplateGalleryState>
  loadMenuState(): Promise<TemplateGalleryState>
} {
  async function loadCatalog(): Promise<TemplateCatalogPackage[]> {
    if (loadSharedCatalog) return loadSharedCatalog()
    const [universeResult, bundledResult] = await Promise.allSettled([
      fetchPackageIndex().then(createTemplateCatalog),
      loadBundledCatalog()
    ])
    const universeCatalog = universeResult.status === 'fulfilled' ? universeResult.value : []
    const bundledCatalog = bundledResult.status === 'fulfilled' ? bundledResult.value : []
    if (universeCatalog.length === 0 && bundledCatalog.length === 0) {
      if (universeResult.status === 'rejected') throw universeResult.reason
      if (bundledResult.status === 'rejected') throw bundledResult.reason
    }
    return mergeTemplateCatalogs(universeCatalog, bundledCatalog)
  }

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

    const catalog = await loadCatalog().catch(() => null)
    if (!catalog) {
      return state
    }

    const catalogBySpec = new Map(
      catalog.map((template) => [template.spec, template])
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
    loadCatalog,
    loadBundledCatalog,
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
    async prepareForInsertion(requested) {
      if (!resolveTemplatePackage) throw new Error('Template preparation is unavailable')
      const template = (await loadCatalog()).find((item) => item.spec === requested.spec)
      if (!template) throw new Error(`Unknown template: ${requested.spec}`)
      return prepareTemplateWorkspace(await resolveTemplatePackage(template))
    },
    async markUsed(template) { await recordTemplateRecent(template) },
    async initializeAsDraft(template) {
      if (!draftsDirPath) {
        throw new Error('Tylina drafts directory is unavailable')
      }

      const updatedAt = now()
      const draftId = createDraftWorkspaceId(updatedAt)
      const draftDirPath = join(draftsDirPath, draftId)
      const draftRootPath = createPersistedDraftWorkspaceRootPath(draftId)
      const entryPath = await initializeTemplatePackage(template, draftDirPath)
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
      const entryPath = await initializeTemplatePackage(template, targetDirPath)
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

export function createTemplatePackageInitializer({
  typstUniverse,
  tylinaSlides,
  tylinaScenarios
}: {
  typstUniverse: InitializeTemplatePackage
  tylinaSlides: InitializeTemplatePackage
  tylinaScenarios: InitializeTemplatePackage
}): InitializeTemplatePackage {
  return (template, targetDirPath) => {
    switch (template.source) {
      case 'tylina-slides':
        return tylinaSlides(template, targetDirPath)
      case 'tylina-scenarios':
        return tylinaScenarios(template, targetDirPath)
      case 'typst-universe':
        return typstUniverse(template, targetDirPath)
    }
  }
}

function mergeTemplateCatalogs(
  universeCatalog: TemplateCatalogPackage[],
  bundledCatalog: TemplateCatalogPackage[]
): TemplateCatalogPackage[] {
  const bySpec = new Map<string, TemplateCatalogPackage>()
  for (const template of [...universeCatalog, ...bundledCatalog]) {
    bySpec.set(template.spec, template)
  }
  return [...bySpec.values()].sort((left, right) =>
    templateSourceRank(left) - templateSourceRank(right) ||
    left.name.localeCompare(right.name, 'en') ||
    left.spec.localeCompare(right.spec, 'en')
  )
}

function templateSourceRank(template: TemplateCatalogPackage): number {
  return templateCatalogSourceRank(template.source)
}

export function registerTemplateGalleryIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: TemplateGalleryApi & {
    recordTemplateRecent?: (template: TemplateCatalogPackage) => Promise<TemplateGalleryState>
  },
  onStateChanged: () => void | Promise<void> = () => undefined
): void {
  ipcMain.handle(TEMPLATE_GALLERY_CHANNELS.loadCatalog, () => service.loadCatalog())
  ipcMain.handle(
    TEMPLATE_GALLERY_CHANNELS.loadBundledCatalog,
    () => service.loadBundledCatalog()
  )
  ipcMain.handle(TEMPLATE_GALLERY_CHANNELS.loadState, () => service.loadState())
  ipcMain.handle(TEMPLATE_GALLERY_CHANNELS.prepareForInsertion, (_event, template: unknown) => {
    if (!service.prepareForInsertion) throw new Error('Template preparation is unavailable')
    return service.prepareForInsertion(normalizeTemplateCatalogPackage(template))
  })
  ipcMain.handle(TEMPLATE_GALLERY_CHANNELS.markUsed, async (_event, template: unknown) => {
    await service.markUsed?.(normalizeTemplateCatalogPackage(template))
    await onStateChanged()
  })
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

async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporaryPath = `${path}.tmp`
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporaryPath, path)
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
