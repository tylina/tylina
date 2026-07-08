import { dialog } from 'electron'

import type { WorkspaceItemSelection } from '../../shared/workspace-persistence'

export async function selectWorkspaceItem(): Promise<WorkspaceItemSelection | null> {
  const result = await dialog.showOpenDialog({
    title: 'Open Typst File or Folder',
    properties: ['openFile', 'openDirectory', 'createDirectory'],
    filters: [{ name: 'Typst', extensions: ['typ'] }]
  })
  if (result.canceled) {
    return null
  }
  const path = result.filePaths[0]
  if (!path) {
    return null
  }
  return path.endsWith('.typ') ? { kind: 'file', path } : { kind: 'workspace', path }
}

export async function selectTypstFile(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    title: 'Open Typst File',
    properties: ['openFile'],
    filters: [{ name: 'Typst', extensions: ['typ'] }]
  })
  return result.canceled ? null : result.filePaths[0] ?? null
}

export async function selectWorkspaceFolder(): Promise<string | null> {
  const result = await dialog.showOpenDialog({
    title: 'Open Workspace Folder',
    properties: ['openDirectory', 'createDirectory']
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
