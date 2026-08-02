import {
  lstat,
  realpath
} from 'node:fs/promises'
import {
  isAbsolute,
  join,
  posix
} from 'node:path'

import type { TemplateCatalogPackage } from '../../shared/template-gallery'
import type {
  ExecuteTinymistCommand
} from './tinymist-command'
import type {
  InitializeTemplatePackage
} from './service'
import {
  copyTemplateDirectory,
  isPathContained,
  normalizePortableRelativePath
} from './directory-scaffold'

export { normalizePortableRelativePath } from './directory-scaffold'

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
    return copyTemplateDirectory({
      sourceRootPath: templateDirPath,
      sourceDirPath: templateDirPath,
      targetDirPath,
      entryPath
    })
  }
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
