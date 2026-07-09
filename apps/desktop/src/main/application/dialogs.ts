import { dialog, type OpenDialogOptions } from 'electron'

import type { WorkspaceItemSelection } from '../../shared/workspace-persistence'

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

export async function selectTemplateProjectFolder(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    title: 'Create Typst Project from Template',
    properties: ['openDirectory', 'createDirectory']
  })
  return result.canceled ? null : result.filePaths[0] ?? null
}
