import { join } from 'node:path'

export interface WorkspacePersistencePaths {
  appDataDir: string
  versionDir: string
  settingsFilePath: string
  recentFilePath: string
  draftsDirPath: string
  templateStateFilePath: string
}

export function createTylinaUserDataDir({
  appDataPath,
  overridePath
}: {
  appDataPath: string
  overridePath?: string | null
}): string {
  const trimmedOverridePath = overridePath?.trim()
  return trimmedOverridePath ? trimmedOverridePath : join(appDataPath, 'Tylina')
}

export function createWorkspacePersistencePaths(appDataDir: string): WorkspacePersistencePaths {
  const versionDir = join(appDataDir, 'v1')

  return {
    appDataDir,
    versionDir,
    settingsFilePath: join(versionDir, 'settings.json'),
    recentFilePath: join(versionDir, 'recent.json'),
    draftsDirPath: join(versionDir, 'drafts'),
    templateStateFilePath: join(versionDir, 'templates.json')
  }
}
