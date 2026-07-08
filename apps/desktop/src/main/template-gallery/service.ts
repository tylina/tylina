import type { IpcMain } from 'electron'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import {
  TEMPLATE_GALLERY_CHANNELS,
  type TemplateCatalogPackage,
  type TemplateGalleryApi,
  type TemplateGalleryState
} from '../../shared/template-gallery'
import type {
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord
} from '../../shared/workspace-persistence'
import { createTemplateCatalog, normalizeTemplateCatalogPackage } from './catalog'
import {
  createDefaultTemplateGalleryState,
  createTemplateRecentEntry,
  mergeTemplateRecents,
  normalizeTemplateGalleryState
} from './state'
import { createWorkspaceRecordFromStorageFolder } from './storage-folder'
import { asString } from './value-normalization'

export type { TemplateCatalogPackage } from '../../shared/template-gallery'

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
