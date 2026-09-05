import {
  lstat,
  realpath
} from 'node:fs/promises'
import {
  isAbsolute,
  join,
  posix
} from 'node:path'

import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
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
} from '@tylina/templates/node/directory-scaffold'

export { normalizePortableRelativePath } from '@tylina/templates/node/directory-scaffold'

export interface ResolvedTemplatePackage {
  packageRootPath: string
  templateRootPath: string
  entryPath: string
  thumbnailPath?: string
}

export type ResolveTemplatePackage = (
  template: TemplateCatalogPackage
) => Promise<ResolvedTemplatePackage>

export function createTinymistTemplatePackageInitializer({
  executeTinymistCommand
}: {
  executeTinymistCommand: ExecuteTinymistCommand
}): InitializeTemplatePackage {
  const resolveTemplate = createTinymistTemplatePackageResolver({
    executeTinymistCommand
  })
  return async (template, targetDirPath) => {
    const resolved = await resolveTemplate(template)
    return copyTemplateDirectory({
      sourceRootPath: resolved.packageRootPath,
      sourceDirPath: resolved.templateRootPath,
      targetDirPath,
      entryPath: resolved.entryPath
    })
  }
}

export function createTinymistTemplatePackageResolver({
  executeTinymistCommand
}: {
  executeTinymistCommand: ExecuteTinymistCommand
}): ResolveTemplatePackage {
  return async (template) => {
    await executeTinymistCommand('tinymist.doGetTemplateEntry', [template.spec])
    const packageRoots = normalizePackageRoots(
      await executeTinymistCommand('tinymist.getResources', ['/dir/package'])
    )
    return findTemplateDirectory({ template, packageRoots })
  }
}

async function findTemplateDirectory({
  template,
  packageRoots
}: {
  template: TemplateCatalogPackage
  packageRoots: string[]
}): Promise<ResolvedTemplatePackage> {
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
  const entryPath = normalizePortableRelativePath(
    template.template.entrypoint,
    'Template entrypoint'
  )

  for (const packageRoot of packageRoots) {
    const packageDirPath = join(packageRoot, ...packageSegments)
    const templateDirPath = join(packageDirPath, ...templateSegments)
    const resolved = await resolveContainedDirectory(packageDirPath, templateDirPath)
    if (resolved) {
      return {
        packageRootPath: resolved.packageRootPath,
        templateRootPath: resolved.templateRootPath,
        entryPath
      }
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

async function resolveContainedDirectory(
  packageDirPath: string,
  templateDirPath: string
): Promise<{
  packageRootPath: string
  templateRootPath: string
} | null> {
  try {
    const [packagePath, templatePath, packageMetadata, templateMetadata] = await Promise.all([
      realpath(packageDirPath),
      realpath(templateDirPath),
      lstat(packageDirPath),
      lstat(templateDirPath)
    ])
    return packageMetadata.isDirectory() &&
      !packageMetadata.isSymbolicLink() &&
      templateMetadata.isDirectory() &&
      !templateMetadata.isSymbolicLink() &&
      isPathContained(packagePath, templatePath)
      ? {
          packageRootPath: packagePath,
          templateRootPath: templatePath
        }
      : null
  } catch {
    return null
  }
}
