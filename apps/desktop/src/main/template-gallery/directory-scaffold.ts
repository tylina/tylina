import { constants } from 'node:fs'
import {
  copyFile,
  lstat,
  mkdir,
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

export function normalizePortableRelativePath(
  value: string,
  label: string,
  { allowRoot = false }: { allowRoot?: boolean } = {}
): string {
  if (!value || value.includes('\\') || posix.isAbsolute(value)) {
    throw new Error(`${label} must be a portable relative path: ${value}`)
  }

  const normalized = posix.normalize(value)
  if (normalized === '.') {
    if (allowRoot) return normalized
    throw new Error(`${label} must name a file: ${value}`)
  }
  if (normalized === '..' || normalized.startsWith('../')) {
    throw new Error(`${label} is outside the template directory: ${value}`)
  }
  return normalized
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
  relativeSegments: string[] = []
): Promise<TemplateFile[]> {
  const files: TemplateFile[] = []
  const entries = await readdir(
    join(templateDirPath, ...relativeSegments),
    { withFileTypes: true }
  )
  entries.sort((left, right) => left.name.localeCompare(right.name, 'en'))

  for (const entry of entries) {
    const entrySegments = [...relativeSegments, entry.name]
    if (entry.isDirectory()) {
      files.push(...await scanTemplateDirectory(templateDirPath, entrySegments))
      continue
    }
    if (entry.isFile()) {
      files.push({
        sourcePath: join(templateDirPath, ...entrySegments),
        relativeSegments: entrySegments
      })
      continue
    }
    throw new Error(`Template contains an unsupported filesystem entry: ${entry.name}`)
  }
  return files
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
