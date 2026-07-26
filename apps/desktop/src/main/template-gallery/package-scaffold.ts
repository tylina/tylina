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

import type { TemplateCatalogPackage } from '../../shared/template-gallery'
import type {
  ExecuteTinymistCommand
} from './tinymist-command'
import type {
  InitializeTemplatePackage
} from './service'

interface TemplateFile {
  sourcePath: string
  relativeSegments: string[]
}

export function createTinymistTemplatePackageInitializer({
  executeTinymistCommand
}: {
  executeTinymistCommand: ExecuteTinymistCommand
}): InitializeTemplatePackage {
  return async (template, targetDirPath) => {
    await executeTinymistCommand('tinymist.doGetTemplateEntry', [template.spec])
    const packageRoots = normalizePackageRoots(
      await executeTinymistCommand('tinymist.getResources', ['/dir/package'])
    )
    const templateDirPath = await findTemplateDirectory({
      template,
      packageRoots
    })
    const entryPath = normalizePortableRelativePath(
      template.template.entrypoint,
      'Template entrypoint'
    )
    const files = await scanTemplateDirectory(templateDirPath)
    assertTemplateEntrypoint(files, entryPath)
    await copyTemplateFiles({
      files,
      targetDirPath
    })
    return entryPath
  }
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

async function findTemplateDirectory({
  template,
  packageRoots
}: {
  template: TemplateCatalogPackage
  packageRoots: string[]
}): Promise<string> {
  const packageSegments = [
    normalizePackageSegment(template.namespace, 'namespace'),
    normalizePackageSegment(template.name, 'name'),
    normalizePackageSegment(template.version, 'version')
  ]
  const templatePath = normalizePortableRelativePath(
    template.template.path,
    'Template path',
    { allowRoot: true }
  )
  const templateSegments = templatePath === '.' ? [] : templatePath.split(posix.sep)

  for (const packageRoot of packageRoots) {
    const packageDirPath = join(packageRoot, ...packageSegments)
    const templateDirPath = join(packageDirPath, ...templateSegments)
    if (await isContainedDirectory(packageDirPath, templateDirPath)) {
      return templateDirPath
    }
  }

  throw new Error(`Tinymist resolved ${template.spec}, but its template directory is unavailable`)
}

function normalizePackageRoots(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new Error('Tinymist returned invalid package directories')
  }
  const roots = value.filter(
    (entry): entry is string => typeof entry === 'string' && isAbsolute(entry)
  )
  if (roots.length === 0) {
    throw new Error('Tinymist returned no absolute package directory')
  }
  return roots
}

function normalizePackageSegment(value: string, label: string): string {
  if (
    !value ||
    value === '.' ||
    value === '..' ||
    value.includes('/') ||
    value.includes('\\')
  ) {
    throw new Error(`Template package ${label} is invalid: ${value}`)
  }
  return value
}

async function isContainedDirectory(
  packageDirPath: string,
  templateDirPath: string
): Promise<boolean> {
  try {
    const [packagePath, templatePath, templateMetadata] = await Promise.all([
      realpath(packageDirPath),
      realpath(templateDirPath),
      lstat(templateDirPath)
    ])
    return templateMetadata.isDirectory() &&
      !templateMetadata.isSymbolicLink() &&
      isPathContained(packagePath, templatePath)
  } catch {
    return false
  }
}

function isPathContained(rootPath: string, candidatePath: string): boolean {
  const relativePath = relative(rootPath, candidatePath)
  return relativePath === '' ||
    (!isAbsolute(relativePath) &&
      relativePath !== '..' &&
      !relativePath.startsWith(`..${sep}`))
}

async function scanTemplateDirectory(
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
