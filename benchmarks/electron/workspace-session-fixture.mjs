import {
  mkdirSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'

export function seedElectronWorkspaceSession({
  fixture,
  mainFilePath,
  mode = 'document',
  userDataPath,
  workspacePath
}) {
  const updatedAt = Date.now()
  const entry = {
    kind: 'workspace',
    rootPath: workspacePath,
    mainFilePath,
    label: fixture.name,
    contentSummary: fixture.source.slice(0, 160),
    updatedAt
  }
  writeElectronWorkspaceSession({
    userDataPath,
    updatedAt,
    workspaceRootPath: workspacePath,
    activeSourceFilePath: mainFilePath,
    currentEntry: entry,
    mode,
    recentEntries: [entry]
  })
}

export function seedSameDirectoryRecentEntries({
  fixture,
  mainFilePath,
  userDataPath,
  workspacePath
}) {
  const updatedAt = Date.now()
  const fileEntry = {
    kind: 'file',
    rootPath: mainFilePath,
    mainFilePath,
    label: fixture.name,
    contentSummary: fixture.source.slice(0, 160),
    updatedAt
  }
  const folderEntry = {
    kind: 'workspace',
    rootPath: workspacePath,
    mainFilePath: null,
    label: 'workspace',
    contentSummary: null,
    updatedAt: updatedAt + 1
  }
  writeElectronWorkspaceSession({
    userDataPath,
    updatedAt,
    workspaceRootPath: workspacePath,
    activeSourceFilePath: mainFilePath,
    currentEntry: fileEntry,
    recentEntries: [fileEntry, folderEntry]
  })
}

function writeElectronWorkspaceSession({
  userDataPath,
  updatedAt,
  workspaceRootPath,
  activeSourceFilePath,
  currentEntry,
  mode = 'document',
  recentEntries
}) {
  const versionPath = join(userDataPath, 'v1')
  mkdirSync(versionPath)
  writeFileSync(join(versionPath, 'settings.json'), JSON.stringify({
    version: 2,
    updatedAt,
    sidebarCollapsed: false,
    currentWorkspaceRootPath: workspaceRootPath,
    activeSourceFilePath,
    mode,
    currentWorkspace: {
      workspaceRootPath,
      activeSourceFilePath,
      entry: currentEntry
    }
  }))
  writeFileSync(join(versionPath, 'recent.json'), JSON.stringify({
    version: 2,
    updatedAt,
    recentEntries,
    workspaces: []
  }))
}
