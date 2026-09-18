import { lstat, readFile, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { createSkillResourceReader, loadCoreSkillInstructions, type ReadTylinaMcpSkillResource } from '@tylina/agent-tools/skills'

export function loadTylinaMcpCoreSkillInstructions({ skillsRootPath }: { skillsRootPath: string }): Promise<string> {
  return loadCoreSkillInstructions(createTylinaMcpSkillResourceReader({ skillsRootPath }))
}

/** The Node host supplies its trusted resource root; validation is shared with browser readers. */
export function createTylinaMcpSkillResourceReader({ skillsRootPath }: { skillsRootPath: string }): ReadTylinaMcpSkillResource {
  let trustedRoot: Promise<string> | null = null
  return createSkillResourceReader({
    async read(path, limit, signal) {
      signal?.throwIfAborted()
      const rootPath = await (trustedRoot ??= resolveTrustedSkillsRoot(skillsRootPath))
      signal?.throwIfAborted()
      const candidatePath = join(rootPath, ...path.split('/'))
      const metadata = await lstat(candidatePath)
      signal?.throwIfAborted()
      if (!metadata.isFile() || metadata.isSymbolicLink() || metadata.size > limit) throw new Error('Skill resource is not a bounded regular file')
      const resolvedPath = await realpath(candidatePath)
      signal?.throwIfAborted()
      if (!isContainedPath(rootPath, resolvedPath)) throw new Error('Skill resource escapes the trusted root')
      return readFile(resolvedPath, { signal })
    }
  })
}

async function resolveTrustedSkillsRoot(skillsRootPath: string): Promise<string> {
  const rootPath = await realpath(skillsRootPath)
  const metadata = await lstat(rootPath)
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) throw new Error('Built-in Skills root is not a regular directory')
  return rootPath
}

function isContainedPath(rootPath: string, candidatePath: string): boolean {
  const relativePath = relative(rootPath, candidatePath)
  return relativePath === '' || (relativePath !== '..' && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath))
}
