import { lstat, readFile, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'

import {
  getWorkspaceAgentSkillResourceIds,
  type WorkspaceAgentSkillId,
  type WorkspaceAgentSkillResourceId
} from '../../shared/workspace-agent-skills'

const MAX_SKILL_RESOURCE_BYTES = 64 * 1024

export type LoadWorkspaceAgentSkillResources = (
  id: WorkspaceAgentSkillId
) => Promise<readonly string[]>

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
    : join(appPath, 'resources', 'skills')
}

export function createWorkspaceAgentSkillResourceLoader({
  skillsRootPath
}: {
  skillsRootPath: string
}): LoadWorkspaceAgentSkillResources {
  const cache = new Map<WorkspaceAgentSkillResourceId, Promise<string>>()

  return async (id) => Promise.all(
    getWorkspaceAgentSkillResourceIds(id).map((resourceId) => {
      let pending = cache.get(resourceId)
      if (!pending) {
        pending = loadSkillResource({ skillsRootPath, resourceId })
        cache.set(resourceId, pending)
      }
      return pending
    })
  )
}

async function loadSkillResource({
  skillsRootPath,
  resourceId
}: {
  skillsRootPath: string
  resourceId: WorkspaceAgentSkillResourceId
}): Promise<string> {
  const rootPath = await realpath(skillsRootPath)
  const skillDirPath = await realpath(join(rootPath, resourceId))
  assertContainedPath(rootPath, skillDirPath, `Skill directory ${resourceId}`)

  const skillFilePath = join(skillDirPath, 'SKILL.md')
  const metadata = await lstat(skillFilePath)
  if (!metadata.isFile() || metadata.isSymbolicLink()) {
    throw new Error(`Built-in Skill entry is not a regular file: ${resourceId}`)
  }
  if (metadata.size > MAX_SKILL_RESOURCE_BYTES) {
    throw new Error(`Built-in Skill entry is too large: ${resourceId}`)
  }

  const source = await readFile(skillFilePath, 'utf8')
  const resolvedSource = source
    .replaceAll('${SKILL_DIR}', skillDirPath)
    .replaceAll('${TYLINA_SKILLS_ROOT}', rootPath)
  return [
    `Tylina bundled Skill resource: ${resourceId}.`,
    `Trusted Skill root: ${skillDirPath}`,
    [
      'In files referenced by this Skill, resolve ${SKILL_DIR} to that trusted Skill root',
      `and resolve \${TYLINA_SKILLS_ROOT} to ${rootPath}.`
    ].join(' '),
    resolvedSource
  ].join('\n')
}

function assertContainedPath(rootPath: string, candidatePath: string, label: string): void {
  const relativePath = relative(rootPath, candidatePath)
  if (
    relativePath === '..' ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) {
    throw new Error(`${label} escapes the built-in Skills root`)
  }
}
