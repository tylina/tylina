import { createEngineOperations } from '@tylina/editor-host/engine-operations'
import { reportAsyncErrors } from './async-errors'
import { createRemoteWorkspaceFiles } from './workspace/remote-files'
import { RepositoryReader } from '@tylina/repository'
import { BrowserStorageError } from './storage/open-database'
import { createBrowserGit } from './git'
import { createBrowserAgent } from './agent'
import { createBrowserCoreSkillCollection } from './agent/core-skill-collection'
import { createManagedSkillService } from '@tylina/agent-tools/managed-skills'
import type { EditorHost } from '@tylina/editor-host'
import { createDocumentIntelligenceHost } from '@tylina/editor-host/document-intelligence-client'
import { createBrowserCompiler, createBrowserLanguageService } from '@tylina/wasm-runtime'
import { createBrowserWorkspaceLinks } from './workspace/links'
import { openWorkspaceDatabase } from './workspace/database'
import { BrowserWorkspaceStore } from './workspace/store'
import { createBrowserWorkspacePersistence } from './workspace/persistence'
import { createBrowserWorkspaceSurface, type BrowserWorkspaceSurface } from './workspace/surface'
import { createBrowserMenus } from './menus'
import { createBrowserSettings } from './settings'
import { createBrowserTools } from './tools'
import { createBrowserTemplates } from './templates'
import { createBrowserHistory } from './history'
import { createBrowserHelp } from './help'
import type { HelpDocumentAsset } from '@tylina/editor-host/help-documents'
import { createBrowserPresenter } from './presenter'
import { createBrowserEditorCommands } from './editor-commands'
import './context-menu.css'
import { createBrowserExports } from './export'
import { createHistoryStorage, createMemoryHistoryStorage } from './history/storage'
import { createBrowserLifecycle } from './lifecycle'
import { packWorkspace } from './workspace/archive'
import { createWorkspaceMaterializer } from './workspace/materialization'
import { createBrowserWorkspaceReads } from './workspace/file-reads'
import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import { translateBrowser } from './locale'
import { validateFontFiles } from './font-import'
import type { BrowserWorkspaceDatabase } from './workspace/database'
import type { TinymistClient } from '@tylina/document-intelligence/protocol'
import type { WorkerTransportOptions } from '@tylina/document-intelligence/protocol'
import type { SourceEditorLanguageServiceApi } from '@tylina/editor-host/source-editor-language-service'
import { createCitationMetadataApi } from '@tylina/editor-host/citation-metadata'
import { createBundledPdfOcrRuntimeAssets } from '@tylina/document-formats/ingestion'
import {
  createBrowserManagedSkillStorage,
  createMemoryManagedSkillStorage
} from './agent/managed-skill-storage'
import { createBrowserAgentPackages } from './agent/packages'

export interface BrowserHostOptions {
  resolveFiles?: WorkerTransportOptions['resolveFiles']
  resolveDirectory?: (rootPath: string, path: string, signal?: AbortSignal, refresh?: boolean) => Promise<void>
  helpAssets?: readonly HelpDocumentAsset[]
  storageName?: string
  applicationVersion?: string
  coreSkillUpdates?: boolean
  database?: BrowserWorkspaceDatabase
  runtime?: {
    compiler: TinymistClient
    sourceCommands: TinymistClient
    languageService: SourceEditorLanguageServiceApi & { dispose(): void }
  }
  workspaceSurface?: BrowserWorkspaceSurface
  workspaceNavigation?: false
  agentNavigation?: EditorHost['agentNavigation']
  sourceNavigation?: EditorHost['sourceNavigation']
  sourceHistory?: EditorHost['sourceHistory']
  onError?(error: Error, context?: 'workspace-persistence'): void
}

export async function createBrowserHost(options: BrowserHostOptions = {}) {
  const storageName = options.storageName ?? 'tylina-workspaces'
  const database = options.database ?? await openWorkspaceDatabase(storageName)
  const reportPersistenceError = (error: Error) => options.onError
    ? options.onError(error, 'workspace-persistence') : console.error(error)
  const lifecycle = createBrowserLifecycle(reportPersistenceError)
  const skills = await createBrowserCoreSkillCollection({
    baseUrl: new URL('.', document.baseURI),
    storageName,
    tylinaVersion: options.applicationVersion ?? '0.0.0',
    persistent: options.database === undefined && options.applicationVersion !== undefined &&
      options.coreSkillUpdates === true
  })
  const managedSkillStorage = options.database
    ? createMemoryManagedSkillStorage()
    : createBrowserManagedSkillStorage(`${storageName}-managed-skills`)
  const managedSkills = createManagedSkillService({ storage: managedSkillStorage })
  const skillUpdateTimer = options.coreSkillUpdates === true
    ? setTimeout(() => { void skills.checkForUpdate() }, 3_000)
    : null
  const store = new BrowserWorkspaceStore(database, storageName, lifecycle.acceptSaved)
  let initialSession: Awaited<ReturnType<typeof store.loadSession>>
  try { initialSession = await store.loadSession() }
  catch (error) {
    store.dispose()
    lifecycle.dispose()
    skills.dispose()
    managedSkills.dispose()
    managedSkillStorage.dispose()
    throw new BrowserStorageError('unavailable', error)
  }
  const onCompilerFailure = (cause: Error) => {
    const error = new Error(translateBrowser('compilerRestart'), { cause })
    if (options.onError) options.onError(error); else console.error(error)
  }
  const menus = createBrowserMenus()
  const git = options.workspaceNavigation === false ? undefined : createBrowserGit(store, lifecycle, storageName)
  const remoteFiles = createRemoteWorkspaceFiles(store, git?.reader ?? new RepositoryReader())
  const resolveFiles = options.resolveFiles ?? remoteFiles.read
  const fileLifetime = new AbortController()
  const materialize = createWorkspaceMaterializer(store, resolveFiles, fileLifetime.signal, options.resolveDirectory)
  const engineOperations = createEngineOperations()
  const compiler = options.runtime?.compiler ?? createBrowserCompiler({ onFailure: onCompilerFailure, resolveFiles, observeOperation: engineOperations.observe('document') })
  const sourceCommands = options.runtime?.sourceCommands ?? createBrowserCompiler({ onFailure: onCompilerFailure, resolveFiles, observeOperation: engineOperations.observe('commands') })
  const languageService = options.runtime?.languageService ?? createBrowserLanguageService({ observeOperation: engineOperations.observe('language') })
  const links = options.workspaceNavigation === false ? undefined : createBrowserWorkspaceLinks(store, lifecycle, menus, git?.reader, remoteFiles)
  if (links) git?.setBranchNavigation(async (url, ref, signal, provider) => {
    const id = crypto.randomUUID()
    const abort = () => links.api.cancel(id)
    signal.addEventListener('abort', abort, { once: true })
    try { return await links.openAddress({ target: { kind: 'repository', url, ref, provider }, dependenciesOnly: false }, id) }
    finally { signal.removeEventListener('abort', abort) }
  })
  const settings = createBrowserSettings()
  const tools = createBrowserTools()
  const presenter = createBrowserPresenter()
  const surface = options.workspaceSurface ?? createBrowserWorkspaceSurface()
  const editor = createBrowserEditorCommands(surface, (error) => {
    const normalized = error instanceof Error ? error : new Error(String(error))
    if (options.onError) options.onError(normalized); else console.error(normalized)
  })
  const exports = createBrowserExports(surface)
  const templates = createBrowserTemplates({ store, surface, lifecycle, canCreateWorkspace: options.workspaceNavigation !== false })
  const packages = createBrowserAgentPackages(fileLifetime.signal)
  const help = options.helpAssets ? createBrowserHelp({ store, lifecycle, assets: options.helpAssets,
    canNavigate: options.workspaceNavigation !== false }) : undefined
  const agent = createBrowserAgent({ storageName, store, lifecycle, templates, packages, resolveFiles, intelligence: sourceCommands,
    resolveDirectory: options.resolveDirectory,
    pdfOcrRuntimeAssets: createBundledPdfOcrRuntimeAssets(new URL('.', document.baseURI)),
    readSkillResource: skills.read, listSkillResources: skills.list, managedSkills,
    showSettings: () => { void settings.api.showSettings('agent') },
    workspaceLabel: (rootPath) => menus.getState().fileState.recentEntries.find((entry) => entry.rootPath === rootPath)?.label ?? 'Tylina' })
  const history = createBrowserHistory(options.database ? createMemoryHistoryStorage() : createHistoryStorage(`${storageName}-history`))
  history.api.storage = options.database ? 'session' : 'browser'
  const persistence = createBrowserWorkspacePersistence(store, surface, (files) => validateFontFiles(sourceCommands, files), materialize)
  Object.assign(persistence, createBrowserWorkspaceReads(store, resolveFiles, fileLifetime.signal, options.resolveDirectory))
  if (options.resolveDirectory) persistence.readWorkspaceDirectory = async ({ rootPath, path }, signal) => {
    try { await options.resolveDirectory!(rootPath, path, AbortSignal.any([fileLifetime.signal, ...signal ? [signal] : []])) }
    catch (error) {
      if (!signal?.aborted && !fileLifetime.signal.aborted && !(error instanceof DOMException && error.name === 'AbortError')) {
        options.onError?.(error instanceof Error ? error : new Error(String(error)))
      }
      throw error
    }
  }
  const readTextFile = persistence.readWorkspaceTextFile
  persistence.readWorkspaceTextFile = async (request) => {
    await resolveFiles(request.rootPath, [request.path], fileLifetime.signal)
    return readTextFile(request)
  }
  const loadSession = persistence.loadSession
  let initialSessionPending = true
  persistence.loadSession = async () => {
    if (!initialSessionPending) return loadSession()
    initialSessionPending = false
    const session = initialSession
    initialSession = null
    return session
  }
  const host: EditorHost = {
    citationMetadata: createCitationMetadataApi(),
    engineOperations: engineOperations.api,
    workspaceAgent: options.agentNavigation ? undefined : agent.api,
    agentNavigation: options.agentNavigation,
    sourceNavigation: options.sourceNavigation,
    sourceHistory: options.sourceHistory,
    documentToolControl: agent.documentToolControl,
    workspaceNavigation: options.workspaceNavigation,
    workspaceLinks: links?.api,
    workspaceGit: git?.api,
    templateGallery: templates.api,
    workspaceHistory: history.api,
    presenter: presenter.api,
    export: exports.api,
    editorCommands: editor.api,
    contentImport: editor.contentImport,
    symbolPalette: { onShow: tools.commands.symbols.subscribe },
    documentIntelligence: createDocumentIntelligenceHost(compiler, sourceCommands),
    sourceEditorLanguageService: languageService,
    workspacePersistence: options.onError
      ? reportAsyncErrors(persistence, reportPersistenceError,
        ['readWorkspaceDirectory', 'readWorkspaceFile', 'readWorkspaceDirectoryEntries',
          'createWorkspaceEntry', 'renameWorkspaceEntry', 'moveWorkspaceEntry',
          'importWorkspaceEntries', 'importWorkspaceFiles', 'deleteWorkspaceEntry']) : persistence,
    applicationMenu: menus.api, editorSettings: settings.api, editorTools: tools.api, applicationLifecycle: lifecycle.api
  }
  return {
    host, menus, links, git, skills, managedSkills, tools, settings, editor, templates, history, presenter, exports, lifecycle, agent, help,
    showAgent: options.agentNavigation?.open ?? agent.show,
    notifyExternalWorkspaceChange: (event: Parameters<BrowserWorkspaceStore['notifyExternalChange']>[0]) => store.notifyExternalChange(event),
    async agentWorkspace(rootPath: string) {
      const { createAgentWorkspace } = await import('./agent/workspace')
      return createAgentWorkspace(rootPath, store, lifecycle, resolveFiles)
    },
    async downloadWorkspace() {
      if (!await lifecycle.save()) throw new Error('Resolve the workspace save issue before exporting')
      const snapshot = lifecycle.snapshot()
      if (!snapshot) throw new Error('No workspace is open')
      const entry = menus.getState().fileState.recentEntries.find((entry) => entry.rootPath === snapshot.rootPath)
      const name = entry?.label ?? createWorkspacePathBasename(snapshot.mainFilePath ?? snapshot.rootPath)
      surface.download(`${name}.zip`, await packWorkspace(await materialize(snapshot), fileLifetime.signal), 'application/zip')
    },
    dispose() { if (skillUpdateTimer) clearTimeout(skillUpdateTimer); fileLifetime.abort(); engineOperations.dispose(); remoteFiles.dispose(); help?.dispose(); agent.dispose(); skills.dispose(); managedSkills.dispose(); managedSkillStorage.dispose(); git?.dispose(); links?.dispose(); editor.dispose(); exports.dispose(); presenter.dispose(); history.dispose(); templates.dispose(); compiler.dispose(); sourceCommands.dispose(); languageService.dispose(); store.dispose(); menus.dispose(); tools.dispose(); settings.dispose(); lifecycle.dispose() }
  }
}

export { createBrowserWorkspaceSurface } from './workspace/surface'
export type { BrowserWorkspaceSurface } from './workspace/surface'
export { packWorkspace, unpackWorkspace } from './workspace/archive'
export { translateBrowser, type BrowserTranslationKey } from './locale'

export { BrowserStorageError } from './storage/open-database'
