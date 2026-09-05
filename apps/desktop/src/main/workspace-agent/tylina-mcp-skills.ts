import { createHash } from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, sep } from 'node:path'

import {
  isCanonicalVirtualWorkspaceRelativePath
} from '@tylina/editor-host/virtual-workspace-path'

export const MAX_MCP_SKILL_RESOURCE_BYTES = 128 * 1024

const SKILL_RESOURCE_MEDIA_TYPES = new Map<string, string>([
  ['.bib', 'application/x-bibtex'],
  ['.json', 'application/json'],
  ['.md', 'text/markdown'],
  ['.toml', 'application/toml'],
  ['.txt', 'text/plain'],
  ['.typ', 'text/x-typst'],
  ['.yaml', 'application/yaml'],
  ['.yml', 'application/yaml']
])

export type TylinaMcpSkillResourceResult =
  | {
      available: true
      path: string
      mediaType: string
      bytes: number
      sha256: string
      content: string
    }
  | {
      available: false
      path: string
      error: string
    }

export type ReadTylinaMcpSkillResource = (request: {
  path: string
}) => Promise<TylinaMcpSkillResourceResult>

export async function loadTylinaMcpCoreSkillInstructions({
  skillsRootPath
}: {
  skillsRootPath: string
}): Promise<string> {
  const result = await createTylinaMcpSkillResourceReader({ skillsRootPath })({
    path: 'typst-authoring/SKILL.md'
  })
  if (!result.available) {
    throw new Error(`Typst authoring core is unavailable: ${result.error}`)
  }
  return result.content
}

export function createTylinaMcpSkillResourceReader({
  skillsRootPath
}: {
  skillsRootPath: string
}): ReadTylinaMcpSkillResource {
  const trustedRoot = resolveTrustedSkillsRoot(skillsRootPath)
  return async ({ path }) => {
    if (!isCanonicalVirtualWorkspaceRelativePath(path)) {
      return unavailable(path, 'Skill resource path is invalid')
    }
    const mediaType = SKILL_RESOURCE_MEDIA_TYPES.get(extname(path).toLowerCase())
    if (!mediaType) {
      return unavailable(path, 'Skill resource is not a supported text file')
    }
    try {
      const rootPath = await trustedRoot
      const candidatePath = join(rootPath, ...path.split('/'))
      const metadata = await lstat(candidatePath)
      if (!metadata.isFile() || metadata.isSymbolicLink()) {
        return unavailable(path, 'Skill resource is not a regular file')
      }
      if (metadata.size > MAX_MCP_SKILL_RESOURCE_BYTES) {
        return unavailable(path, 'Skill resource exceeds the read limit')
      }
      const resolvedPath = await realpath(candidatePath)
      if (!isContainedPath(rootPath, resolvedPath)) {
        return unavailable(path, 'Skill resource escapes the trusted root')
      }
      const bytes = await readFile(resolvedPath)
      if (bytes.byteLength > MAX_MCP_SKILL_RESOURCE_BYTES) {
        return unavailable(path, 'Skill resource exceeds the read limit')
      }
      let content: string
      try {
        content = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        return unavailable(path, 'Skill resource is not valid UTF-8 text')
      }
      return {
        available: true,
        path,
        mediaType,
        bytes: bytes.byteLength,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        content
      }
    } catch {
      return unavailable(path, 'Skill resource is unavailable')
    }
  }
}

async function resolveTrustedSkillsRoot(skillsRootPath: string): Promise<string> {
  const rootPath = await realpath(skillsRootPath)
  const metadata = await lstat(rootPath)
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
    throw new Error('Built-in Skills root is not a regular directory')
  }
  return rootPath
}

function isContainedPath(rootPath: string, candidatePath: string): boolean {
  const relativePath = relative(rootPath, candidatePath)
  return relativePath === '' || (
    relativePath !== '..' &&
    !relativePath.startsWith(`..${sep}`) &&
    !isAbsolute(relativePath)
  )
}

function unavailable(path: string, error: string): TylinaMcpSkillResourceResult {
  return { available: false, path, error }
}
