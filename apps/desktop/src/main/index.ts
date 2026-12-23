import { createDesktopPiRuntime } from './workspace-agent/pi-runtime'
import { createDesktopPiTools } from './workspace-agent/pi-tools'
import { createDesktopPiCompileGate } from './workspace-agent/pi-compile-gate'
import { createModelHttp } from '@tylina/agent-harness/http'
import type { WorkspaceAgentCatalogService } from './workspace-agent/agent-catalog'
import { createDesktopModelConnections } from './workspace-agent/model-connections'
import { registerDesktopModelConnectionsIpc } from './workspace-agent/model-connections-ipc'
import { registerWorkspaceLinksIpc } from './workspace-links'
import { WORKSPACE_LINK_CHANNELS } from '@tylina/editor-host/workspace-links'
import { createDesktopEngineOperations } from './engine-operations'
import { registerEditorTypographySettings } from './editor-typography'
import { registerEditorSettingsIpc } from './editor-settings-ipc'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, net, safeStorage, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import desktopPackage from '../../package.json'
import {
  createDefaultSidecarProcessOptions,
  createDocumentIntelligenceService,
  registerDocumentIntelligenceIpc
} from './document-intelligence/service'
import { registerSourceEditorLanguageServiceIpc } from './source-editor/language-service-ipc'
import { createDesktopLanguageServices } from './source-editor/services'
import {
  createWorkspacePersistenceService,
  registerWorkspacePersistenceIpc
} from './workspace-persistence/service'
import {
  createTylinaUserDataDir,
  createWorkspacePersistencePaths
} from './workspace-persistence/paths'
import {
  createTemplatePackageInitializer,
  createTemplateGalleryService,
  registerTemplateGalleryIpc
} from './template-gallery/service'
import { createTemplateTinymistCommandExecutor } from './template-gallery/tinymist-command'
import {
  createTinymistTemplatePackageInitializer,
  createTinymistTemplatePackageResolver
} from '@tylina/templates/node/package-scaffold'
import { createTinymistPackageInspector } from '@tylina/templates/node/package-source'
import { loadTypstPreviewPackageCatalog } from '@tylina/templates/node/package-index'
import {
  createBundledSlideThemeCatalogLoader,
  createBundledSlideThemeInitializer,
  createBundledSlideThemeResolver,
  resolveBundledSlideThemePreviewRootPath
} from '@tylina/templates/node/bundled-slides'
import {
  createBundledScenarioCatalogLoader,
  createBundledScenarioInitializer,
  createBundledScenarioResolver,
  resolveBundledScenarioPreviewRootPath
} from '@tylina/templates/node/bundled-scenarios'
import {
  createTemplatePackageResolver,
  createTemplateRegistry
} from '@tylina/templates/node/registry'
import {
  createTemplateWorkspaceMaterializer
} from './template-gallery/materializer'
import { createApplicationMenuTemplate } from './application/menu'
import { EDITOR_COMMAND_CHANNELS } from '@tylina/editor-host/editor-commands'
import type {
  DocumentContextMenuRequest,
  DocumentContextMenuResult
} from '@tylina/editor-host/editor-commands'
import type { EditorClipboardPayload } from '@tylina/editor-host/clipboard'
import { readEditorClipboardPayload } from './application/editor-clipboard'
import { createMainWindow } from './application/window'
import { createRendererFailureHandler } from './application/renderer-failure'
import { createHostPathActions } from './application/path-actions'
import {
  ApplicationWindowLifecycle,
  collectTypstPathsFromArgv
} from './application/window-lifecycle'
import { createExportFileService, registerExportIpc } from './export/service'
import {
  selectExportDirectory,
  selectExportFile,
  selectImageFile,
  selectManagedSkillArchive,
  selectTemplateProjectFolder,
  selectTypstFile,
  selectWorkspaceSaveFile,
  selectWorkspaceFolder,
  selectWorkspaceItem
} from './application/dialogs'
import {
  createImageInsertCommandFromBytes,
  readLocalImageInsertCommand
} from './application/image-insertion'
import {
  DEFAULT_DOCUMENT_BLOCK_CONTROL_MODE,
  DEFAULT_DOCUMENT_ENTER_BEHAVIOR,
  DEFAULT_AUTOMATIC_PREAMBLE_ENTRY_ENABLED,
  DEFAULT_EXTERNAL_EDIT_ANIMATION_MODE,
  DEFAULT_SMOOTH_CARET_ANIMATION_ENABLED,
  EDITOR_SETTINGS_CHANNELS,
  normalizeEditorSettingsSection,
  type ColorThemePreference,
  type DocumentBlockControlMode,
  type DocumentEnterBehavior,
  type ExternalEditAnimationMode,
  type MathConversionPreference,
  type WhitespaceHintDisplay
} from '@tylina/editor-host/editor-settings'
import { TEMPLATE_GALLERY_CHANNELS } from '@tylina/editor-host/template-gallery'
import { EXPORT_CHANNELS } from '@tylina/editor-host/export'
import { SYMBOL_PALETTE_CHANNELS } from '@tylina/editor-host/symbol-palette'
import { EDITOR_TOOLS_CHANNELS } from '@tylina/editor-host/editor-tools'
import {
  createProfilingTraceService,
  registerProfilingTraceIpc
} from './profiling/trace-service'
import {
  resolveAppLocale,
  translate,
  type AppLocale,
  type LocalePreference
} from '@tylina/editor-host/locale'
import { createWorkspaceHistoryService } from './workspace-history/service'
import { readWorkspaceHistoryRecovery } from './workspace-history/recovery'
import { registerWorkspaceHistoryIpc } from './workspace-history/ipc'
import { setupWorkspaceGit } from './workspace-git'
import { registerCitationMetadataIpc } from './citation-metadata'
import { WORKSPACE_HISTORY_CHANNELS } from '@tylina/editor-host/workspace-history'
import { CONTENT_IMPORT_CHANNELS } from '@tylina/editor-host/content-import'
import {
  createWorkspaceTerminalService,
  registerWorkspaceTerminalIpc
} from './workspace-terminal/service'
import { WORKSPACE_TERMINAL_CHANNELS } from '@tylina/editor-host/workspace-terminal'
import { createWorkspaceAgentService } from './workspace-agent/service'
import { registerWorkspaceAgentIpc } from './workspace-agent/ipc'
import { createManagedSkillService } from '@tylina/agent-tools/managed-skills'
import { createDesktopManagedSkillStorage } from './workspace-agent/managed-skill-storage'
import { createBuiltInMcpLauncher, resolveBuiltInMcpOcrAssetsRoot } from './workspace-agent/built-in-mcp'
import { registerExternalAgentConnectionIpc } from './workspace-agent/external-connection-ipc'
import {
  createExecutableInspector,
  createWorkspaceAgentCatalogService,
  resolveConfiguredExecutable
} from './workspace-agent/agent-catalog'
import {
  createConfiguredAgentStore
} from './workspace-agent/configured-agents'
import {
  createConfiguredMcpServerStore
} from './workspace-agent/configured-mcp-servers'
import {
  resolveBuiltInSkillsRootPath
} from './workspace-agent/skill-resources'
import {
  createWorkspaceAgentMcpService
} from './workspace-agent/mcp-service'
import {
  createTylinaMcpAppControlServer
} from './workspace-agent/tylina-mcp-app-control'
import {
  inspectTylinaMcpTemplate,
  listTylinaMcpTemplates
} from '@tylina/agent-tools/templates'
import {
  createTylinaMcpRendererControl
} from './workspace-agent/tylina-mcp-renderer-control'
import { WORKSPACE_AGENT_CHANNELS } from '@tylina/editor-host/workspace-agent'
import {
  APPLICATION_MENU_CHANNELS,
  DEFAULT_APPLICATION_MENU_DISPLAY_STATE,
  DEFAULT_APPLICATION_MENU_FILE_STATE,
  DISPLAY_MENU_ITEM_IDS,
  normalizeApplicationMenuDisplayState,
  normalizeApplicationMenuFileState,
  type ApplicationMenuDisplayState,
  type ApplicationMenuFileState
} from '@tylina/editor-host/application-menu'
import { createPresenterService, registerPresenterIpc } from './presenter/service'
import { PRESENTER_CHANNELS } from '@tylina/editor-host/presenter'
import { createApplicationUpdateRuntime } from './application-update/runtime'
import { createHelpDocumentActions } from './help-documents/actions'
import { HELP_DOCUMENT_CHANNELS } from '@tylina/editor-host/help-documents'
import { createCoreSkillCollectionUpdateRuntime } from './core-skill-update/runtime'
import { createNodeCoreSkillCollectionRuntime } from '@tylina/node-runtime/core-skill-runtime'

const isDev = !app.isPackaged
const userDataOverride = process.env.TYLINA_USER_DATA_DIR?.trim()
if (userDataOverride) app.setPath('userData', userDataOverride)
const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) app.quit()
const remoteDebuggingPort = process.env.TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT?.trim()
const engineOperations = createDesktopEngineOperations()
const { sourceEditorLanguageService, templateLanguageService } = createDesktopLanguageServices(engineOperations.observe('language'))
const workspacePersistencePaths = createWorkspacePersistencePaths(
  createTylinaUserDataDir({
    appDataPath: app.getPath('appData'),
    overridePath: process.env.TYLINA_USER_DATA_DIR
  })
)
const packagedSkillsRootPath = resolveBuiltInSkillsRootPath({
  isPackaged: app.isPackaged,
  appPath: app.getAppPath(),
  resourcesPath: process.resourcesPath
})
const skillUpdateManifestOverride = isDev
  ? process.env.TYLINA_SKILL_UPDATE_MANIFEST_URL?.trim()
  : undefined
const coreSkillCollectionManager = createNodeCoreSkillCollectionRuntime({
  packagedSkillsRootPath,
  collectionsDirPath: workspacePersistencePaths.coreSkillCollectionsDirPath,
  tylinaVersion: desktopPackage.version,
  enabled: !isDev || Boolean(skillUpdateManifestOverride),
  request: (input, init) => net.fetch(input instanceof URL ? input.href : input, init),
  ...(skillUpdateManifestOverride
    ? { manifestUrl: skillUpdateManifestOverride }
    : {})
})
const coreSkillCollection = coreSkillCollectionManager.selection
const builtInSkillsRootPath = coreSkillCollection.skillsRootPath
const hostPathActions = createHostPathActions({
  platform: process.platform,
  revealPath: (path) => shell.showItemInFolder(path),
  openPath: async (path) => {
    await shell.openPath(path)
  }
})
const updateManifestOverride = isDev
  ? process.env.TYLINA_UPDATE_MANIFEST_URL?.trim()
  : undefined
const helpDocumentActions = createHelpDocumentActions({
  isPackaged: app.isPackaged,
  appPath: app.getAppPath(),
  resourcesPath: process.resourcesPath,
  openExternal: (url) => shell.openExternal(url),
  showDocument: (result) => showRendererAction(
    HELP_DOCUMENT_CHANNELS.open,
    result
  )
})
const applicationUpdateRuntime = createApplicationUpdateRuntime({
  ipcMain,
  currentVersion: desktopPackage.version,
  preferencesFilePath:
    workspacePersistencePaths.applicationUpdatePreferencesFilePath,
  ...(updateManifestOverride
    ? { manifestUrl: updateManifestOverride }
    : {})
})
const coreSkillCollectionUpdateRuntime = createCoreSkillCollectionUpdateRuntime({
  checkForUpdate: coreSkillCollectionManager.checkForUpdate
})
const workspaceHistoryService = createWorkspaceHistoryService({
  historyDirPath: workspacePersistencePaths.historyDirPath
})
const workspaceTerminalService = createWorkspaceTerminalService({
  draftsDirPath: workspacePersistencePaths.draftsDirPath
})
const workspaceAgentCatalogService = createWorkspaceAgentCatalogService({
  isPackaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  clientVersion: desktopPackage.version,
  testCwd: workspacePersistencePaths.versionDir,
  configuredAgentStore: createConfiguredAgentStore({
    filePath: workspacePersistencePaths.agentConfigFilePath
  })
})
const sidecarProcessOptions = createDefaultSidecarProcessOptions()
const documentIntelligenceService = createDocumentIntelligenceService(sidecarProcessOptions, engineOperations.observe)
const inspectWorkspaceAgentExecutable =
  createExecutableInspector(process.platform)
const templatePreviewRootPath = resolveBundledSlideThemePreviewRootPath({
  isPackaged: app.isPackaged,
  appPath: app.getAppPath()
})
const scenarioPreviewRootPath = resolveBundledScenarioPreviewRootPath({
  isPackaged: app.isPackaged,
  appPath: app.getAppPath()
})
const executeTemplateTinymistCommand = createTemplateTinymistCommandExecutor({
  service: templateLanguageService,
  rootPath: workspacePersistencePaths.versionDir
})
const loadBundledSlideThemeCatalog = createBundledSlideThemeCatalogLoader({
  skillsRootPath: builtInSkillsRootPath,
  previewRootPath: templatePreviewRootPath
})
const loadBundledScenarioCatalog = createBundledScenarioCatalogLoader({
  skillsRootPath: builtInSkillsRootPath,
  previewRootPath: scenarioPreviewRootPath
})
const loadBundledTemplateCatalog = async () => (
  await Promise.all([
    loadBundledSlideThemeCatalog(),
    loadBundledScenarioCatalog()
  ])
).flat()
const resolveTemplatePackage = createTemplatePackageResolver({
  typstUniverse: createTinymistTemplatePackageResolver({
    executeTinymistCommand: executeTemplateTinymistCommand
  }),
  tylinaSlides: createBundledSlideThemeResolver({
    skillsRootPath: builtInSkillsRootPath,
    loadCatalog: loadBundledSlideThemeCatalog,
    previewRootPath: templatePreviewRootPath
  }),
  tylinaScenarios: createBundledScenarioResolver({
    skillsRootPath: builtInSkillsRootPath,
    loadCatalog: loadBundledScenarioCatalog,
    previewRootPath: scenarioPreviewRootPath
  })
})
const templateRegistry = createTemplateRegistry({
  loadBundledCatalog: loadBundledTemplateCatalog,
  resolveTemplate: resolveTemplatePackage
})
const inspectPackage = createTinymistPackageInspector({
  executeTinymistCommand: executeTemplateTinymistCommand,
  loadCatalog: (signal) => loadTypstPreviewPackageCatalog(fetch, signal)
})
const templateWorkspaceMaterializer = createTemplateWorkspaceMaterializer({
  loadCatalog: templateRegistry.loadCatalog,
  resolveTemplate: resolveTemplatePackage
})
let editorWindow: BrowserWindow | null = null
const managedSkills = createManagedSkillService({
  storage: createDesktopManagedSkillStorage(
    join(workspacePersistencePaths.versionDir, 'managed-skills')
  )
})
const tylinaMcpRendererControl = createTylinaMcpRendererControl({
  ipcMain,
  getWindow: () => editorWindow
})
const tylinaMcpAppControlServer = createTylinaMcpAppControlServer({
  rendererControl: tylinaMcpRendererControl,
  managedSkills,
  packages: { inspectPackage },
  templates: {
    listTemplates: (request) => listTylinaMcpTemplates({
      loadCatalog: templateRegistry.loadCatalog,
      request
    }),
    inspectTemplate: (request) => inspectTylinaMcpTemplate({
      inspectTemplate: templateRegistry.inspectTemplate,
      request
    }),
    materializeTemplate: (request) => templateWorkspaceMaterializer.materialize(request)
  }
})
const launchBuiltInMcp = createBuiltInMcpLauncher(tylinaMcpAppControlServer, {
  executablePath: process.execPath, entrypointPath: join(import.meta.dirname, 'tylina-mcp.js'),
  skillsRootPath: builtInSkillsRootPath, sidecar: sidecarProcessOptions, ocrAssetsRootPath: resolveBuiltInMcpOcrAssetsRoot({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() })
})
registerExternalAgentConnectionIpc({ ipcMain, getWindow: () => editorWindow,
  draftsDirPath: workspacePersistencePaths.draftsDirPath, rendererControl: tylinaMcpRendererControl,
  launch: launchBuiltInMcp, revoke: (token) => tylinaMcpAppControlServer.revokeSession(token)
})
const workspaceAgentMcpService = createWorkspaceAgentMcpService({
  configuredServerStore: createConfiguredMcpServerStore({
    filePath: workspacePersistencePaths.mcpServerConfigFilePath
  }),
  createBuiltInServer: launchBuiltInMcp,
  resolveExecutable: (command) => resolveConfiguredExecutable(command, {
    env: process.env,
    platform: process.platform,
    canExecute: inspectWorkspaceAgentExecutable
  }),
  clientVersion: desktopPackage.version,
  testCwd: workspacePersistencePaths.versionDir
})
const modelConnections = createDesktopModelConnections({
  filePath: join(workspacePersistencePaths.versionDir, 'model-connections.json'),
  encryption: {
    available: () => safeStorage.isEncryptionAvailable() &&
      (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
    encrypt: value => safeStorage.encryptString(value),
    decrypt: bytes => safeStorage.decryptString(bytes)
  }
})
const piOpenSessions = new Map<string, string>()
const desktopAgentCatalog: WorkspaceAgentCatalogService = {
  ...workspaceAgentCatalogService,
  async listAgents() {
    const external = await workspaceAgentCatalogService.listAgents()
    const models = (await modelConnections.api.list()).filter(entry => !entry.archived)
    return { ...external, agents: [
      ...models.map(entry => ({ id: entry.id, kind: 'model' as const, source: 'bundled' as const,
        name: 'Pi · ' + entry.name, description: entry.model, launchHint: null })),
      ...external.agents
    ] }
  },
  async testAgentConnection(request) {
    const entry = (await modelConnections.api.list()).find(value => value.id === request.agentId && !value.archived)
    if (!entry) return workspaceAgentCatalogService.testAgentConnection(request)
    if (!entry.hasKey) return { agentName: 'Pi · ' + entry.name, protocolVersion: 1, authenticationRequired: true }
    const account = await modelConnections.connection(entry.id)
    await createModelHttp().catalog(account, account.signal)
    return { agentName: 'Pi · ' + entry.name, protocolVersion: 1, authenticationRequired: false }
  }
}
const workspaceAgentService = createWorkspaceAgentService({
  draftsDirPath: workspacePersistencePaths.draftsDirPath,
  defaultAgentId: null,
  readSourceRevision: async (workspaceIdentityPath) => {
    const result = await tylinaMcpRendererControl.request({
      kind: 'get-editor-context',
      requestId: randomUUID(),
      workspaceIdentityPath
    })
    if (result.kind !== 'get-editor-context') {
      throw new Error('Tylina returned the wrong editor context result')
    }
    return result.context.revision
  },
  listAgents: () => desktopAgentCatalog.listAgents(),
  createRuntime: async (options) => {
    const entry = (await modelConnections.api.list()).find(value => value.id === options.agentId && !value.archived)
    if (!entry) return workspaceAgentCatalogService.createRuntime({
      ...options, mcpServers: await workspaceAgentMcpService.createSessionServers(options)
    })
    return createDesktopPiRuntime({
      connection: entry, resolveConnection: () => modelConnections.connection(entry.id),
      sessionsRoot: join(workspacePersistencePaths.versionDir, 'pi-sessions', entry.id), cwd: options.cwd,
      callbacks: options.callbacks, openSessions: piOpenSessions,
      async openTools(signal) {
        const server = await launchBuiltInMcp(options)
        return createDesktopPiTools({ server, cwd: options.cwd, workspaceIdentityPath: options.workspaceIdentityPath,
          renderer: tylinaMcpRendererControl, clientVersion: desktopPackage.version,
          revoke: token => tylinaMcpAppControlServer.revokeSession(token), signal,
          validation: { validateMutation: createDesktopPiCompileGate({ cwd: options.cwd,
            workspaceIdentityPath: options.workspaceIdentityPath, renderer: tylinaMcpRendererControl, intelligence: documentIntelligenceService }) }
        })
      }
    })
  }
})
const presenterService = createPresenterService({
  isDev,
  preloadPath: join(import.meta.dirname, '../preload/presenter.mjs'),
  rendererHtmlPath: join(import.meta.dirname, '../renderer/presenter.html'),
  rendererUrl: process.env.ELECTRON_RENDERER_URL
})
let whitespaceHintDisplay: WhitespaceHintDisplay = 'symbol'
let documentBlockControlMode: DocumentBlockControlMode = DEFAULT_DOCUMENT_BLOCK_CONTROL_MODE
let documentEnterBehavior: DocumentEnterBehavior = DEFAULT_DOCUMENT_ENTER_BEHAVIOR
let smoothCaretAnimationEnabled = DEFAULT_SMOOTH_CARET_ANIMATION_ENABLED
let automaticPreambleEntryEnabled = DEFAULT_AUTOMATIC_PREAMBLE_ENTRY_ENABLED
let externalEditAnimationMode = DEFAULT_EXTERNAL_EDIT_ANIMATION_MODE
let colorTheme: ColorThemePreference = 'system'
let mathConversion: MathConversionPreference = 'native-typst'
let localePreference: LocalePreference = 'system'
let applicationMenuDisplayState: ApplicationMenuDisplayState = {
  ...DEFAULT_APPLICATION_MENU_DISPLAY_STATE
}
let applicationMenuFileState: ApplicationMenuFileState = {
  ...DEFAULT_APPLICATION_MENU_FILE_STATE
}
let quickPptxAvailable = false
const applicationWindowLifecycle = new ApplicationWindowLifecycle({
  app,
  ipcMain,
  getWindow: () => editorWindow,
  onRendererGone: createRendererFailureHandler({
    filePath: join(workspacePersistencePaths.versionDir, 'renderer-failure.json'),
    appVersion: desktopPackage.version,
    getLocale: () => resolveAppLocale(localePreference, app.getLocale()),
    showMessageBox: (window, options) => dialog.showMessageBox(window, options),
    requestRestart: () => {
      app.relaunch()
      app.quit()
    },
    onError: (error) => console.error('Failed to record or present renderer failure:', error)
  }),
  prepareToQuit: async () => {
    try {
      await workspaceAgentService.dispose()
    } finally {
      try {
        await tylinaMcpAppControlServer.dispose()
      } finally {
        tylinaMcpRendererControl.dispose()
        managedSkills.dispose()
      }
    }
  },
  onQuitPreparationError: (error) => {
    console.error('Failed to close Agent sessions before app quit', error)
  }
})

if (hasSingleInstanceLock) {
  applicationWindowLifecycle.register()
  for (const path of collectTypstPathsFromArgv(process.argv.slice(1), process.cwd())) {
    applicationWindowLifecycle.queueOpenTypstPath(path)
  }
  app.on('open-file', (event, path) => {
    event.preventDefault()
    applicationWindowLifecycle.queueOpenTypstPath(path)
  })
  app.on('second-instance', (_event, argv, workingDirectory) => {
    for (const path of collectTypstPathsFromArgv(argv.slice(1), workingDirectory)) {
      applicationWindowLifecycle.queueOpenTypstPath(path)
    }
  })
}

if (isDev && remoteDebuggingPort) {
  app.commandLine.appendSwitch('remote-debugging-port', remoteDebuggingPort)
}

registerDocumentIntelligenceIpc(
  ipcMain,
  documentIntelligenceService
)
registerSourceEditorLanguageServiceIpc(ipcMain, sourceEditorLanguageService)
const workspacePersistenceService = createWorkspacePersistenceService({
  settingsFilePath: workspacePersistencePaths.settingsFilePath,
  recentFilePath: workspacePersistencePaths.recentFilePath,
  draftsDirPath: workspacePersistencePaths.draftsDirPath,
  selectWorkspaceItem,
  selectTypstFile,
  selectWorkspaceFolder,
  selectWorkspaceSaveFile,
  revealPathInFinder: (path) => shell.showItemInFolder(path),
  showPathInfo: hostPathActions.showPathInfo,
  openPath: hostPathActions.openPath,
  copyText: (text) => clipboard.writeText(text),
  recoverWorkspace: ({ rootPath, mainFilePath }) =>
    readWorkspaceHistoryRecovery({
      service: workspaceHistoryService,
      rootPath,
      mainFilePath
    }),
  deleteAppWorkspaceData: (rootPath) => workspaceHistoryService.deleteWorkspace(rootPath),
  moveAppWorkspaceData: (fromRootPath, toRootPath) =>
    workspaceHistoryService.moveWorkspace(fromRootPath, toRootPath)
})
const workspaceGitAccess = setupWorkspaceGit(ipcMain, workspacePersistenceService, getEditorWindow)
registerCitationMetadataIpc(ipcMain, getEditorWindow)
registerWorkspacePersistenceIpc(ipcMain, workspaceGitAccess.service)
registerWorkspaceLinksIpc(ipcMain, workspaceGitAccess.service, getEditorWindow, () => resolveAppLocale(localePreference, app.getLocale()))
registerWorkspaceHistoryIpc(ipcMain, workspaceHistoryService)
registerWorkspaceTerminalIpc(ipcMain, workspaceTerminalService)
registerDesktopModelConnectionsIpc({ ipcMain, connections: modelConnections.api, getWindow: getEditorWindow })
registerWorkspaceAgentIpc(
  ipcMain,
  workspaceAgentService,
  desktopAgentCatalog,
  workspaceAgentMcpService,
  managedSkills,
  selectManagedSkillArchive
)
registerPresenterIpc(ipcMain, presenterService)
ipcMain.handle(EDITOR_SETTINGS_CHANNELS.requestShowSettings, (event, value: unknown) => {
  event.sender.send(
    EDITOR_SETTINGS_CHANNELS.showSettings,
    normalizeEditorSettingsSection(value)
  )
})
ipcMain.on(APPLICATION_MENU_CHANNELS.updateDisplayState, (_event, value: unknown) => {
  const state = normalizeApplicationMenuDisplayState(value)
  if (!state) return
  applicationMenuDisplayState = state
  updateApplicationMenuDisplayChecks(state)
})
ipcMain.on(APPLICATION_MENU_CHANNELS.updateFileState, (_event, value: unknown) => {
  const state = normalizeApplicationMenuFileState(value)
  if (!state || JSON.stringify(state) === JSON.stringify(applicationMenuFileState)) return
  applicationMenuFileState = state
  void refreshApplicationMenu()
})
ipcMain.on(EXPORT_CHANNELS.updateQuickPptxAvailable, (_event, value: unknown) => {
  if (typeof value !== 'boolean' || value === quickPptxAvailable) return
  quickPptxAvailable = value
  void refreshApplicationMenu()
})
const templateGalleryService = createTemplateGalleryService({
  resolveTemplatePackage,
  templateStateFilePath: workspacePersistencePaths.templateStateFilePath,
  draftsDirPath: workspacePersistencePaths.draftsDirPath,
  selectTemplateProjectFolder,
  loadCatalog: templateRegistry.loadCatalog,
  loadBundledCatalog: loadBundledTemplateCatalog,
  initializeTemplatePackage: createTemplatePackageInitializer({
    typstUniverse: createTinymistTemplatePackageInitializer({
      executeTinymistCommand: executeTemplateTinymistCommand
    }),
    tylinaSlides: createBundledSlideThemeInitializer({
      skillsRootPath: builtInSkillsRootPath,
      loadCatalog: loadBundledSlideThemeCatalog
    }),
    tylinaScenarios: createBundledScenarioInitializer({
      skillsRootPath: builtInSkillsRootPath,
      loadCatalog: loadBundledScenarioCatalog
    })
  })
})
registerTemplateGalleryIpc(ipcMain, templateGalleryService, () => refreshApplicationMenu())
registerExportIpc(
  ipcMain,
  createExportFileService({
    draftsDirPath: workspacePersistencePaths.draftsDirPath,
    chooseFile: selectExportFile,
    chooseDirectory: selectExportDirectory,
    revealPath: (path) => shell.showItemInFolder(path)
  })
)
registerProfilingTraceIpc(ipcMain, createProfilingTraceService())
registerEditorSettingsIpc({
  ipcMain,
  read: () => ({
    whitespaceHintDisplay,
    colorTheme,
    localePreference,
    mathConversion,
    documentBlockControlMode,
    documentEnterBehavior,
    smoothCaretAnimationEnabled,
    automaticPreambleEntryEnabled,
    externalEditAnimationMode
  }),
  write: {
    whitespaceHintDisplay: setWhitespaceHintDisplay,
    colorTheme: setColorTheme,
    localePreference: setLocalePreference,
    mathConversion: setMathConversion,
    documentBlockControlMode: setDocumentBlockControlMode,
    documentEnterBehavior: setDocumentEnterBehavior,
    smoothCaretAnimationEnabled: setSmoothCaretAnimation,
    automaticPreambleEntryEnabled: setAutomaticPreambleEntry,
    externalEditAnimationMode: setExternalEditAnimationMode
  }
})
registerEditorTypographySettings({ ipcMain, getEditorWindow })
ipcMain.handle(CONTENT_IMPORT_CHANNELS.readClipboard, () => readEditorClipboardPayload(clipboard))
ipcMain.handle(
  EDITOR_COMMAND_CHANNELS.showDocumentContextMenu,
  (event, request: DocumentContextMenuRequest) =>
    new Promise<DocumentContextMenuResult>((resolve) => {
      const selectedText = request.selectedText
      const pastePayload = readEditorClipboardPayload(clipboard)
      const locale = resolveAppLocale(localePreference, app.getLocale())
      let settled = false
      const settle = (result: DocumentContextMenuResult): void => {
        if (!settled) {
          settled = true
          resolve(result)
        }
      }
      const menu = Menu.buildFromTemplate([
        {
          label: translate(locale, 'menu.cut'),
          accelerator: 'CmdOrCtrl+X',
          enabled: request.canEdit && selectedText.length > 0,
          click: () => {
            clipboard.writeText(selectedText)
            settle({ command: 'cut' })
          }
        },
        {
          label: translate(locale, 'menu.copy'),
          accelerator: 'CmdOrCtrl+C',
          enabled: selectedText.length > 0,
          click: () => {
            clipboard.writeText(selectedText)
            settle({ command: 'copy' })
          }
        },
        {
          label: translate(locale, 'menu.paste'),
          accelerator: 'CmdOrCtrl+V',
          enabled: request.canEdit && hasClipboardText(pastePayload),
          click: () => settle({
            command: 'paste',
            paste: { mode: 'smart', payload: pastePayload }
          })
        },
        {
          label: translate(locale, 'menu.pasteAsPlainText'),
          accelerator: 'CmdOrCtrl+Shift+V',
          enabled: request.canEdit && pastePayload.plainText.length > 0,
          click: () => settle({
            command: 'paste',
            paste: { mode: 'plain-text', payload: pastePayload }
          })
        },
        {
          label: translate(locale, 'menu.pasteRichTextAsTypst'),
          enabled: request.canEdit && hasRichClipboardText(pastePayload),
          click: () => settle({
            command: 'paste',
            paste: { mode: 'rich-text', payload: pastePayload }
          })
        },
        {
          label: translate(locale, 'menu.pasteMarkdownAsTypst'),
          enabled: request.canEdit && pastePayload.plainText.length > 0,
          click: () => settle({
            command: 'paste',
            paste: { mode: 'markdown', payload: pastePayload }
          })
        }
      ])
      menu.popup({
        window: BrowserWindow.fromWebContents(event.sender) ?? undefined,
        callback: () => settle(null)
      })
    })
)

function createWindow(): void {
  const window = createMainWindow({
    isDev,
    preloadPath: join(import.meta.dirname, '../preload/index.mjs'),
    rendererHtmlPath: join(import.meta.dirname, '../renderer/index.html'),
    rendererUrl: process.env.ELECTRON_RENDERER_URL,
    sourceEditorLanguageService
  })
  editorWindow = window
  applicationUpdateRuntime.attachWindow(window)
  coreSkillCollectionUpdateRuntime.attachWindow(window)
  applicationWindowLifecycle.attachWindow(window)
  window.once('closed', () => {
    if (editorWindow !== window) return
    editorWindow = null
    quickPptxAvailable = false
    void refreshApplicationMenu()
  })
}

if (hasSingleInstanceLock) void app.whenReady().then(async () => {
  await refreshApplicationMenu()
  createWindow()

  app.on('activate', () => {
    if (!editorWindow || editorWindow.isDestroyed()) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('will-quit', () => {
  modelConnections.dispose()
  applicationUpdateRuntime.dispose()
  coreSkillCollectionUpdateRuntime.dispose()
  coreSkillCollectionManager.dispose()
  workspacePersistenceService.dispose()
  workspaceTerminalService.dispose()
  presenterService.dispose()
  sourceEditorLanguageService.dispose?.()
  templateLanguageService.dispose?.()
})

async function refreshApplicationMenu(): Promise<void> {
  const state = await templateGalleryService.loadMenuState().catch(() => null)
  const locale = resolveAppLocale(localePreference, app.getLocale())
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      createApplicationMenuTemplate({
        appName: app.name,
        platform: process.platform,
        templateState: state ?? null,
        whitespaceHintDisplay,
        documentBlockControlMode,
        documentEnterBehavior,
        smoothCaretAnimationEnabled,
        externalEditAnimationMode,
        colorTheme,
        mathConversion,
        locale,
        localePreference,
        displayState: applicationMenuDisplayState,
        fileState: applicationMenuFileState,
        quickPptxAvailable,
        onSetWhitespaceHintDisplay: setWhitespaceHintDisplay,
        onSetDocumentBlockControlMode: setDocumentBlockControlMode,
        onSetDocumentEnterBehavior: setDocumentEnterBehavior,
        onSetSmoothCaretAnimation: setSmoothCaretAnimation,
        onSetExternalEditAnimationMode: setExternalEditAnimationMode,
        onSetColorTheme: setColorTheme,
        onSetMathConversion: setMathConversion,
        onSetLocale: setLocalePreference,
        onOpenSettings: () => showRendererAction(
          EDITOR_SETTINGS_CHANNELS.showSettings
        ),
        onOpenTemplateGallery: () => showTemplateGallery(null),
        onOpenTemplate: (template) => showTemplateGallery({ spec: template.spec }),
        onOpenQuiver: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showQuiver),
        onOpenMathEditor: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showMathEditor),
        onOpenTableEditor: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showTableEditor),
        onOpenMermaidEditor: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showMermaidEditor),
        onOpenQuickInsert: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showQuickInsert),
        onOpenDocumentReuse: () => showRendererAction(
          EDITOR_TOOLS_CHANNELS.showDocumentReuse
        ),
        onOpenPackagePrefix: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showPackagePrefix),
        onOpenTheoremInsertion: () => showRendererAction(
          EDITOR_TOOLS_CHANNELS.showTheoremInsertion
        ),
        onOpenDocumentSetup: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showDocumentSetup),
        onInsertContent: (command) => showRendererAction(
          EDITOR_COMMAND_CHANNELS.insertMarkup,
          command
        ),
        onPasteClipboardImage: insertClipboardImage,
        onInsertLocalImage: () => void insertLocalImage(locale),
        onOpenSymbolPalette: () => showRendererAction(SYMBOL_PALETTE_CHANNELS.show),
        onOpenAgent: () => showRendererAction(WORKSPACE_AGENT_CHANNELS.show),
        onOpenFonts: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showFonts),
        onOpenStatistics: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showStatistics),
        onOpenProfiling: () => showRendererAction(EDITOR_TOOLS_CHANNELS.showProfiling),
        onQuickExportPdf: () => showExportAction(EXPORT_CHANNELS.quickPdf),
        onQuickExportPptx: () => showExportAction(EXPORT_CHANNELS.quickPptx),
        onOpenExportTool: () => showExportAction(EXPORT_CHANNELS.showTool),
        onOpenImportTool: () => showRendererAction(CONTENT_IMPORT_CHANNELS.showTool),
        onNewDraft: () => showRendererAction(APPLICATION_MENU_CHANNELS.newDraft),
        onOpenRepository: () => showRendererAction(WORKSPACE_LINK_CHANNELS.show),
        onOpenWorkspaceItem: (kind) => showRendererAction(
          APPLICATION_MENU_CHANNELS.openWorkspaceItem,
          kind
        ),
        onOpenRecentEntry: (entry) => showRendererAction(
          APPLICATION_MENU_CHANNELS.openRecentEntry,
          entry
        ),
        onSaveWorkspace: () => showRendererAction(
          APPLICATION_MENU_CHANNELS.saveWorkspace
        ),
        onSaveWorkspaceAs: () => showRendererAction(
          APPLICATION_MENU_CHANNELS.saveWorkspaceAs
        ),
        onTogglePreambleArea: () => showRendererAction(
          EDITOR_COMMAND_CHANNELS.togglePreambleArea
        ),
        onSetSplitView: (visible) => showRendererAction(
          APPLICATION_MENU_CHANNELS.setSplitView,
          visible
        ),
        onSetSlidesMode: (visible) => showRendererAction(
          APPLICATION_MENU_CHANNELS.setSlidesMode,
          visible
        ),
        onSetSidebarVisible: (visible) => showRendererAction(
          APPLICATION_MENU_CHANNELS.setSidebarVisible,
          visible
        ),
        onShowNodes: () => showRendererAction(APPLICATION_MENU_CHANNELS.showNodes),
        onSetAgentVisible: (visible) => showRendererAction(
          WORKSPACE_AGENT_CHANNELS.setPanelOpen,
          visible
        ),
        onSetTerminalVisible: (visible) => showRendererAction(
          WORKSPACE_TERMINAL_CHANNELS.setPanelOpen,
          visible
        ),
        onOpenPresenter: () => showRendererAction(PRESENTER_CHANNELS.show),
        onUndo: () => showRendererAction(EDITOR_COMMAND_CHANNELS.undo),
        onRedo: () => showRendererAction(EDITOR_COMMAND_CHANNELS.redo),
        onSelectAll: () => showRendererAction(EDITOR_COMMAND_CHANNELS.selectAll),
        onFind: () => showRendererAction(APPLICATION_MENU_CHANNELS.find),
        onFindNext: () => showRendererAction(APPLICATION_MENU_CHANNELS.findNext),
        onFindPrevious: () => showRendererAction(APPLICATION_MENU_CHANNELS.findPrevious),
        onPaste: (mode) => showRendererAction(
          EDITOR_COMMAND_CHANNELS.paste,
          { mode, payload: readEditorClipboardPayload(clipboard) }
        ),
        onFormat: (command) => showRendererAction(
          EDITOR_COMMAND_CHANNELS.format,
          command
        ),
        onFormatDocument: () => showRendererAction(
          EDITOR_COMMAND_CHANNELS.formatDocument
        ),
        onOpenHistory: () => showRendererAction(WORKSPACE_HISTORY_CHANNELS.show),
        onToggleTerminalMaximized: () => showRendererAction(
          WORKSPACE_TERMINAL_CHANNELS.toggleMaximized
        ),
        onNewTerminal: () => showRendererAction(
          WORKSPACE_TERMINAL_CHANNELS.newSession
        ),
        onCloseActiveTerminal: () => showRendererAction(
          WORKSPACE_TERMINAL_CHANNELS.closeActiveSession
        ),
        onNextTerminal: () => showRendererAction(
          WORKSPACE_TERMINAL_CHANNELS.nextSession
        ),
        onPreviousTerminal: () => showRendererAction(
          WORKSPACE_TERMINAL_CHANNELS.previousSession
        ),
        onOpenHelpDocument: (documentId) => {
          void helpDocumentActions.openDocument(documentId, locale)
        },
        onOpenWebsite: helpDocumentActions.openWebsite,
        onOpenFeedback: helpDocumentActions.openFeedback,
        onOpenAbout: () => showRendererAction(
          EDITOR_TOOLS_CHANNELS.showAbout,
          { version: desktopPackage.version }
        )
      })
    )
  )
}

function hasClipboardText(payload: EditorClipboardPayload): boolean {
  return payload.typstSource !== undefined ||
    payload.markdownText !== undefined ||
    payload.texSource !== undefined ||
    payload.officeMathml !== undefined ||
    Boolean(payload.plainText || payload.html)
}

function hasRichClipboardText(payload: EditorClipboardPayload): boolean {
  return Boolean(payload.html || payload.officeMathml)
}

function updateApplicationMenuDisplayChecks(state: ApplicationMenuDisplayState): void {
  const menu = Menu.getApplicationMenu()
  const splitView = menu?.getMenuItemById(DISPLAY_MENU_ITEM_IDS.splitView)
  const slidesMode = menu?.getMenuItemById(DISPLAY_MENU_ITEM_IDS.slidesMode)
  const sidebar = menu?.getMenuItemById(DISPLAY_MENU_ITEM_IDS.sidebar)
  const agent = menu?.getMenuItemById(DISPLAY_MENU_ITEM_IDS.agent)
  const terminal = menu?.getMenuItemById(DISPLAY_MENU_ITEM_IDS.terminal)
  if (splitView) splitView.checked = state.splitView
  if (slidesMode) slidesMode.checked = state.slidesMode
  if (sidebar) sidebar.checked = state.sidebarVisible
  if (agent) agent.checked = state.agentVisible
  if (terminal) terminal.checked = state.terminalVisible
}

function insertClipboardImage(): void {
  const image = clipboard.readImage()
  const command = image.isEmpty()
    ? { kind: 'error', reason: 'empty-clipboard' } as const
    : createImageInsertCommandFromBytes({
        contents: image.toPNG(),
        mimeType: 'image/png',
        suggestedName: 'image.png',
        emptyReason: 'empty-clipboard'
      })
  showRendererAction(EDITOR_COMMAND_CHANNELS.insertImage, command)
}

async function insertLocalImage(locale: AppLocale): Promise<void> {
  const path = await selectImageFile({ title: translate(locale, 'menu.insertLocalImage') })
  if (!path) return
  showRendererAction(
    EDITOR_COMMAND_CHANNELS.insertImage,
    await readLocalImageInsertCommand({ path })
  )
}

function setLocalePreference(locale: LocalePreference): void {
  localePreference = locale
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(EDITOR_SETTINGS_CHANNELS.setLocale, locale)
  void refreshApplicationMenu()
}

function setColorTheme(theme: ColorThemePreference): void {
  colorTheme = theme
  nativeTheme.themeSource = theme
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(EDITOR_SETTINGS_CHANNELS.setColorTheme, theme)
  void refreshApplicationMenu()
}

function setWhitespaceHintDisplay(display: WhitespaceHintDisplay): void {
  whitespaceHintDisplay = display
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(
    EDITOR_SETTINGS_CHANNELS.setWhitespaceHintDisplay,
    display
  )
  void refreshApplicationMenu()
}

function setMathConversion(mode: MathConversionPreference): void {
  mathConversion = mode
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(EDITOR_SETTINGS_CHANNELS.setMathConversion, mode)
  void refreshApplicationMenu()
}

function setDocumentBlockControlMode(mode: DocumentBlockControlMode): void {
  documentBlockControlMode = mode
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(
    EDITOR_SETTINGS_CHANNELS.setDocumentBlockControlMode,
    mode
  )
  void refreshApplicationMenu()
}

function setDocumentEnterBehavior(behavior: DocumentEnterBehavior): void {
  documentEnterBehavior = behavior
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(
    EDITOR_SETTINGS_CHANNELS.setDocumentEnterBehavior,
    behavior
  )
  void refreshApplicationMenu()
}

function setSmoothCaretAnimation(enabled: boolean): void {
  smoothCaretAnimationEnabled = enabled
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(
    EDITOR_SETTINGS_CHANNELS.setSmoothCaretAnimation,
    enabled
  )
  void refreshApplicationMenu()
}

function setAutomaticPreambleEntry(enabled: boolean): void {
  automaticPreambleEntryEnabled = enabled
  getEditorWindow()?.webContents.send(
    EDITOR_SETTINGS_CHANNELS.setAutomaticPreambleEntry,
    enabled
  )
}

function setExternalEditAnimationMode(mode: ExternalEditAnimationMode): void {
  externalEditAnimationMode = mode
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(
    EDITOR_SETTINGS_CHANNELS.setExternalEditAnimationMode,
    mode
  )
  void refreshApplicationMenu()
}

function showTemplateGallery(payload: { spec?: string } | null): void {
  const targetWindow = getEditorWindow()
  targetWindow?.webContents.send(TEMPLATE_GALLERY_CHANNELS.showBrowser, payload)
}

function showExportAction(channel: string): void {
  showRendererAction(channel)
}

function showRendererAction(channel: string, payload?: unknown): void {
  const targetWindow = getEditorWindow()
  if (payload === undefined) {
    targetWindow?.webContents.send(channel)
  } else {
    targetWindow?.webContents.send(channel, payload)
  }
}

function getEditorWindow(): BrowserWindow | null {
  return editorWindow && !editorWindow.isDestroyed() ? editorWindow : null
}
