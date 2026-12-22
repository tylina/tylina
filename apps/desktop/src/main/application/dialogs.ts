import { BrowserWindow, dialog, type OpenDialogOptions, type SaveDialogOptions, type WebContents } from 'electron'
import { join } from 'node:path'

import type { ExportFormatId } from '@tylina/editor-host/export'
import type { WorkspaceItemSelection } from '@tylina/editor-host/workspace-persistence'
import { SUPPORTED_IMAGE_FILE_EXTENSIONS } from '@tylina/editor-host/image-types'

interface WorkspaceDialogOptions {
  defaultPath?: string
}

export async function selectWorkspaceItem({
  defaultPath
}: WorkspaceDialogOptions = {}): Promise<WorkspaceItemSelection | null> {
  const options: OpenDialogOptions = {
    title: 'Open Typst File or Folder',
    properties: ['openFile', 'openDirectory', 'createDirectory'],
    filters: [{ name: 'Typst', extensions: ['typ'] }]
  }
  if (defaultPath) {
    options.defaultPath = defaultPath
  }

  const result = await dialog.showOpenDialog(options)
  if (result.canceled) {
    return null
  }
  const path = result.filePaths[0]
  if (!path) {
    return null
  }
  return path.endsWith('.typ') ? { kind: 'file', path } : { kind: 'workspace', path }
}

export async function selectTypstFile({
  defaultPath
}: WorkspaceDialogOptions = {}): Promise<string | null> {
  const options: OpenDialogOptions = {
    title: 'Open Typst File',
    properties: ['openFile'],
    filters: [{ name: 'Typst', extensions: ['typ'] }]
  }
  if (defaultPath) {
    options.defaultPath = defaultPath
  }

  const result = await dialog.showOpenDialog(options)
  return result.canceled ? null : result.filePaths[0] ?? null
}

export async function selectWorkspaceFolder({
  defaultPath
}: WorkspaceDialogOptions = {}): Promise<string | null> {
  const options: OpenDialogOptions = {
    title: 'Open Workspace Folder',
    properties: ['openDirectory', 'createDirectory']
  }
  if (defaultPath) {
    options.defaultPath = defaultPath
  }

  const result = await dialog.showOpenDialog(options)
  return result.canceled ? null : result.filePaths[0] ?? null
}

export async function selectWorkspaceSaveFile({
  defaultPath,
  suggestedName
}: WorkspaceDialogOptions & { suggestedName: string } = {
  suggestedName: 'Untitled.typ'
}): Promise<string | null> {
  const options: SaveDialogOptions = {
    title: 'Save Typst Document',
    defaultPath: defaultPath ? join(defaultPath, suggestedName) : suggestedName,
    filters: [{ name: 'Typst', extensions: ['typ'] }]
  }
  const result = await dialog.showSaveDialog(options)
  return result.canceled ? null : result.filePath ?? null
}

export async function selectImageFile({
  title
}: {
  title: string
}): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    title,
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: SUPPORTED_IMAGE_FILE_EXTENSIONS }]
  })
  return result.canceled ? null : result.filePaths[0] ?? null
}

export async function selectTemplateProjectFolder(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    title: 'Create Typst Project from Template',
    properties: ['openDirectory', 'createDirectory']
  })
  return result.canceled ? null : result.filePaths[0] ?? null
}

export async function selectExportFile({
  defaultPath,
  extension,
  format
}: {
  defaultPath: string
  extension: string
  format: ExportFormatId
}): Promise<string | null> {
  const options: SaveDialogOptions = {
    title: `Export ${format.toUpperCase()}`,
    defaultPath,
    filters: [{ name: format.toUpperCase(), extensions: [extension] }]
  }
  const result = await dialog.showSaveDialog(options)
  return result.canceled ? null : result.filePath ?? null
}

export async function selectExportDirectory({
  defaultPath
}: {
  defaultPath: string
}): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    title: 'Choose Export Folder',
    defaultPath,
    properties: ['openDirectory', 'createDirectory']
  })
  return result.canceled ? null : result.filePaths[0] ?? null
}

// Keep the file picker owned by the requesting document window. The browser
// editor uses its existing file input; the Electron desktop does not need it.
export async function selectManagedSkillArchive(sender: WebContents): Promise<string | null> {
  const owner = BrowserWindow.fromWebContents(sender)
  if (!owner || owner.isDestroyed()) return null
  const result = await dialog.showOpenDialog(owner, {
    properties: ['openFile'],
    filters: [{ name: 'ZIP', extensions: ['zip'] }]
  })
  return result.canceled ? null : result.filePaths[0] ?? null
}
