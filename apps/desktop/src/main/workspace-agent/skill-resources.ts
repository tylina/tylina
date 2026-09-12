import { join } from 'node:path'

export function resolveBuiltInSkillsRootPath({
  isPackaged,
  appPath,
  resourcesPath
}: {
  isPackaged: boolean
  appPath: string
  resourcesPath: string
}): string {
  return isPackaged
    ? join(resourcesPath, 'skills')
    : join(appPath, '..', '..', 'integrations', 'tylina-skill', 'skills')
}
