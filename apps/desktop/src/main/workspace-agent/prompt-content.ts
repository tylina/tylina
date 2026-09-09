import { createWorkspaceAgentTextAttachment } from '@tylina/agent-tools/prompt'
export { summarizeWorkspaceAgentAttachment } from '@tylina/agent-tools/prompt'
import type { ContentBlock } from '@agentclientprotocol/sdk'
import { stat } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

import type {
  WorkspaceAgentPromptAttachment
} from '@tylina/editor-host/workspace-agent'
import {
  createWorkspaceAgentSkillInstruction,
  getWorkspaceAgentSkillEntrypoint,
  type WorkspaceAgentSkillInvocation
} from '@tylina/editor-host/workspace-agent-skills'

export async function createWorkspaceAgentPromptContent({
  cwd,
  prompt,
  skill,
  skillsRootPath,
  attachments
}: {
  cwd: string
  prompt: string
  skill: WorkspaceAgentSkillInvocation | null
  skillsRootPath?: string
  attachments: WorkspaceAgentPromptAttachment[]
}): Promise<ContentBlock[]> {
  const content: ContentBlock[] = [{ type: 'text', text: prompt }]
  if (skill) {
    content.push({
      type: 'text',
      text: createWorkspaceAgentSkillInstruction(skill) + (skillsRootPath
        ? `\nRead the selected Skill directly at ${join(skillsRootPath, getWorkspaceAgentSkillEntrypoint(skill.id).skill, 'SKILL.md')}.`
        : ''),
      annotations: { audience: ['assistant'], priority: 0.8 }
    })
  }
  for (const attachment of attachments) {
    content.push(attachment.kind === 'workspace-entry'
      ? await createWorkspaceEntryResourceLink(cwd, attachment)
      : { type: 'text', text: createWorkspaceAgentTextAttachment(attachment), annotations: { audience: ['assistant'] } })
  }
  return content
}

async function createWorkspaceEntryResourceLink(
  cwd: string,
  attachment: Extract<WorkspaceAgentPromptAttachment, { kind: 'workspace-entry' }>
): Promise<ContentBlock> {
  const rootPath = resolve(cwd)
  const entryPath = resolve(rootPath, ...attachment.path.split('/'))
  const relativeEntryPath = relative(rootPath, entryPath)
  if (
    relativeEntryPath === '..' ||
    relativeEntryPath.startsWith(`..${sep}`) ||
    isAbsolute(relativeEntryPath)
  ) {
    throw new Error(`Workspace attachment escapes the session root: ${attachment.path}`)
  }
  let entryStat
  try {
    entryStat = await stat(entryPath)
  } catch {
    throw new Error(`Workspace attachment is unavailable: ${attachment.path}`)
  }
  const actualKind = entryStat.isDirectory()
    ? 'folder'
    : entryStat.isFile()
      ? 'file'
      : null
  if (actualKind !== attachment.entryKind) {
    throw new Error(`Workspace attachment type changed: ${attachment.path}`)
  }
  return {
    type: 'resource_link',
    uri: pathToFileURL(entryPath).href,
    name: basename(entryPath),
    title: attachment.path,
    description: attachment.entryKind === 'folder'
      ? 'Workspace folder attached by the user in Tylina.'
      : 'Workspace file attached by the user in Tylina.',
    ...(entryStat.isFile() ? { size: entryStat.size } : {}),
    annotations: {
      audience: ['assistant'],
      lastModified: entryStat.mtime.toISOString()
    }
  }
}
