import { constants } from 'node:fs'
import {
  copyFile,
  lstat,
  mkdir,
  opendir,
  readdir,
  realpath
} from 'node:fs/promises'
import {
  isAbsolute,
  join,
  posix,
  relative,
  sep
} from 'node:path'
import { normalizePortableRelativePath } from '@tylina/templates/paths'
export { normalizePortableRelativePath } from '@tylina/templates/paths'

export interface TemplateFile {
  sourcePath: string
  relativeSegments: string[]
}

export async function copyTemplateDirectory({
  sourceRootPath,
  sourceDirPath,
  targetDirPath,
  entryPath
}: {
  sourceRootPath: string
  sourceDirPath: string
  targetDirPath: string
  entryPath: string
}): Promise<string> {
  const normalizedEntryPath = normalizePortableRelativePath(
    entryPath,
    'Template entrypoint'
  )
  const [resolvedRootPath, resolvedSourcePath, sourceMetadata] = await Promise.all([
    realpath(sourceRootPath),
    realpath(sourceDirPath),
    lstat(sourceDirPath)
  ])
  if (
    !sourceMetadata.isDirectory() ||
    sourceMetadata.isSymbolicLink() ||
    !isPathContained(resolvedRootPath, resolvedSourcePath)
  ) {
    throw new Error('Template directory is outside its trusted resource root')
  }

  const files = await scanTemplateDirectory(resolvedSourcePath)
  assertTemplateEntrypoint(files, normalizedEntryPath)
  await copyTemplateFiles({ files, targetDirPath })
  return normalizedEntryPath
}

export function isPathContained(rootPath: string, candidatePath: string): boolean {
  const relativePath = relative(rootPath, candidatePath)
  return relativePath === '' ||
    (!isAbsolute(relativePath) &&
      relativePath !== '..' &&
      !relativePath.startsWith(`..${sep}`))
}

export async function scanTemplateDirectory(
  templateDirPath: string,
  relativeSegments: string[] = [],
  options: { signal?: AbortSignal; maxFiles?: number; maxEntries?: number; maxDepth?: number } = {}
): Promise<TemplateFile[]> {
  const files: TemplateFile[] = []
  let entryCount = 0
  const visit = async (segments: string[]) => {
    options.signal?.throwIfAborted()
    if (segments.length > (options.maxDepth ?? 64)) throw new Error('Template directory nesting exceeds its budget')
    for await (const entry of await opendir(join(templateDirPath, ...segments))) {
      options.signal?.throwIfAborted()
      if (++entryCount > (options.maxEntries ?? 16_384)) throw new Error('Template inventory exceeds its budget')
      const next = [...segments, entry.name]
      if (entry.isDirectory()) await visit(next)
      else if (entry.isFile()) {
        if (files.length >= (options.maxFiles ?? 2_048)) throw new Error('Template file inventory exceeds its budget')
        files.push({ sourcePath: join(templateDirPath, ...next), relativeSegments: next })
      } else throw new Error(`Template contains an unsupported filesystem entry: ${entry.name}`)
    }
  }
  await visit(relativeSegments)
  return files.sort((a, b) => a.relativeSegments.join('/').localeCompare(b.relativeSegments.join('/'), 'en'))
}

function assertTemplateEntrypoint(files: TemplateFile[], entryPath: string): void {
  const entrySegments = entryPath.split(posix.sep)
  if (!files.some((file) => sameSegments(file.relativeSegments, entrySegments))) {
    throw new Error(`Template entrypoint does not exist: ${entryPath}`)
  }
}

function sameSegments(left: string[], right: string[]): boolean {
  return left.length === right.length &&
    left.every((segment, index) => segment === right[index])
}

async function copyTemplateFiles({
  files,
  targetDirPath
}: {
  files: TemplateFile[]
  targetDirPath: string
}): Promise<void> {
  await assertEmptyTargetDirectory(targetDirPath)
  await mkdir(targetDirPath, { recursive: true })
  for (const file of files) {
    const targetPath = join(targetDirPath, ...file.relativeSegments)
    await mkdir(join(targetDirPath, ...file.relativeSegments.slice(0, -1)), {
      recursive: true
    })
    await copyFile(file.sourcePath, targetPath, constants.COPYFILE_EXCL)
  }
}

async function assertEmptyTargetDirectory(targetDirPath: string): Promise<void> {
  try {
    const metadata = await lstat(targetDirPath)
    if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
      throw new Error(`Template target is not a directory: ${targetDirPath}`)
    }
    if ((await readdir(targetDirPath)).length > 0) {
      throw new Error(`Template target directory is not empty: ${targetDirPath}`)
    }
  } catch (error) {
    if (isMissingPathError(error)) return
    throw error
  }
}

function isMissingPathError(error: unknown): boolean {
  return error instanceof Error &&
    'code' in error &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
}
