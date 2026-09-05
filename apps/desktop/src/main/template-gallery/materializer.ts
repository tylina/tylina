import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { constants } from 'node:fs'
import {
  copyFile,
  lstat,
  mkdir,
  realpath,
  rmdir,
  stat,
  unlink
} from 'node:fs/promises'
import { dirname, isAbsolute, join, posix, relative, sep } from 'node:path'

import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
import {
  isPathContained,
  normalizePortableRelativePath,
  scanTemplateDirectory,
  type TemplateFile
} from '@tylina/templates/node/directory-scaffold'
import type { ResolveTemplatePackage } from './package-scaffold'

const MAX_MATERIALIZED_TEMPLATE_FILES = 2_048
const MAX_MATERIALIZED_TEMPLATE_FILE_BYTES = 64 * 1_024 * 1_024
const MAX_MATERIALIZED_TEMPLATE_TOTAL_BYTES = 256 * 1_024 * 1_024
const MAX_RELOCATION_ATTEMPTS = 100

export interface TemplateMaterializationRequest {
  spec: string
  workspaceRootPath: string
  destination?: string
}

export interface TemplateMaterializationSuccess {
  available: true
  template: Pick<TemplateCatalogPackage, 'source' | 'spec' | 'name' | 'version'>
  destination: string
  entrypoint: string
  relocated: boolean
  createdFiles: string[]
  unchangedFiles: string[]
  avoidedConflicts: string[]
}

export interface TemplateMaterializationFailure {
  available: false
  spec: string
  error: string
  conflicts?: string[]
}

export type TemplateMaterializationResult =
  | TemplateMaterializationSuccess
  | TemplateMaterializationFailure

export interface TemplateWorkspaceMaterializer {
  materialize(request: TemplateMaterializationRequest): Promise<TemplateMaterializationResult>
}

interface PlannedTemplateFile extends TemplateFile {
  workspaceRelativePath: string
  targetPath: string
  action: 'create' | 'unchanged' | 'conflict'
}

interface MaterializationPlan {
  workspaceRootPath: string
  destination: string
  files: PlannedTemplateFile[]
  conflicts: string[]
}

export function createTemplateWorkspaceMaterializer({
  loadCatalog,
  resolveTemplate
}: {
  loadCatalog(): Promise<TemplateCatalogPackage[]>
  resolveTemplate: ResolveTemplatePackage
}): TemplateWorkspaceMaterializer {
  return {
    async materialize(request) {
      const template = (await loadCatalog()).find(
        (candidate) => candidate.spec === request.spec
      )
      if (!template) {
        return unavailable(request.spec, `Unknown template: ${request.spec}`)
      }

      try {
        const workspaceRootPath = await requireWorkspaceRoot(request.workspaceRootPath)
        const resolved = await resolveTemplate(template)
        const templateRootPath = await requireTemplateRoot({
          packageRootPath: resolved.packageRootPath,
          templateRootPath: resolved.templateRootPath
        })
        const files = await loadBoundedTemplateFiles(templateRootPath)
        requireEntrypoint(files, resolved.entryPath)

        const requestedDestination = request.destination === undefined
          ? null
          : normalizeDestination(request.destination)
        const rootPlan = await planMaterialization({
          workspaceRootPath,
          destination: requestedDestination ?? '.',
          files
        })
        let plan = rootPlan
        let relocated = false
        let avoidedConflicts: string[] = []

        if (rootPlan.conflicts.length > 0) {
          if (requestedDestination !== null) {
            return unavailable(
              request.spec,
              'Template conflicts with existing different workspace files.',
              rootPlan.conflicts
            )
          }
          avoidedConflicts = rootPlan.conflicts
          plan = await findRelocationPlan({
            workspaceRootPath,
            template,
            files
          })
          relocated = true
        }

        await applyMaterializationPlan(plan)
        const destination = plan.destination
        return {
          available: true,
          template: {
            source: template.source,
            spec: template.spec,
            name: template.name,
            version: template.version
          },
          destination,
          entrypoint: joinPortable(destination, resolved.entryPath),
          relocated,
          createdFiles: pathsForAction(plan, 'create'),
          unchangedFiles: pathsForAction(plan, 'unchanged'),
          avoidedConflicts
        }
      } catch (error) {
        return unavailable(request.spec, formatError(error))
      }
    }
  }
}

async function requireWorkspaceRoot(path: string): Promise<string> {
  const rootPath = await realpath(path)
  const metadata = await stat(rootPath)
  if (!metadata.isDirectory()) {
    throw new Error('Template workspace root is not a directory')
  }
  return rootPath
}

async function requireTemplateRoot({
  packageRootPath,
  templateRootPath
}: {
  packageRootPath: string
  templateRootPath: string
}): Promise<string> {
  const [packageRoot, templateRoot, metadata] = await Promise.all([
    realpath(packageRootPath),
    realpath(templateRootPath),
    lstat(templateRootPath)
  ])
  if (
    !metadata.isDirectory() ||
    metadata.isSymbolicLink() ||
    !isPathContained(packageRoot, templateRoot)
  ) {
    throw new Error('Template directory is outside its trusted package root')
  }
  return templateRoot
}

async function loadBoundedTemplateFiles(templateRootPath: string): Promise<TemplateFile[]> {
  const files = await scanTemplateDirectory(templateRootPath)
  if (files.length === 0 || files.length > MAX_MATERIALIZED_TEMPLATE_FILES) {
    throw new Error('Template has an unsupported number of files')
  }
  let totalBytes = 0
  for (const file of files) {
    const metadata = await stat(file.sourcePath)
    if (!metadata.isFile() || metadata.size > MAX_MATERIALIZED_TEMPLATE_FILE_BYTES) {
      throw new Error(`Template file exceeds the materialization budget: ${
        file.relativeSegments.join('/')
      }`)
    }
    totalBytes += metadata.size
    if (totalBytes > MAX_MATERIALIZED_TEMPLATE_TOTAL_BYTES) {
      throw new Error('Template exceeds the total materialization budget')
    }
  }
  return files
}

function requireEntrypoint(files: TemplateFile[], entryPath: string): void {
  const normalized = normalizePortableRelativePath(entryPath, 'Template entrypoint')
  const entrySegments = normalized.split(posix.sep)
  if (!files.some((file) => sameSegments(file.relativeSegments, entrySegments))) {
    throw new Error(`Template entrypoint does not exist: ${entryPath}`)
  }
}

function normalizeDestination(value: string): string {
  return normalizePortableRelativePath(value, 'Template destination', { allowRoot: true })
}

async function planMaterialization({
  workspaceRootPath,
  destination,
  files
}: {
  workspaceRootPath: string
  destination: string
  files: TemplateFile[]
}): Promise<MaterializationPlan> {
  const destinationSegments = destination === '.' ? [] : destination.split(posix.sep)
  const plannedFiles: PlannedTemplateFile[] = []
  for (const file of files) {
    const workspaceSegments = [...destinationSegments, ...file.relativeSegments]
    const workspaceRelativePath = workspaceSegments.join(posix.sep)
    const targetPath = join(workspaceRootPath, ...workspaceSegments)
    await requireSafeTargetAncestors({
      workspaceRootPath,
      segments: workspaceSegments.slice(0, -1)
    })
    const action = await classifyTarget(file.sourcePath, targetPath)
    plannedFiles.push({ ...file, workspaceRelativePath, targetPath, action })
  }
  return {
    workspaceRootPath,
    destination,
    files: plannedFiles,
    conflicts: plannedFiles
      .filter((file) => file.action === 'conflict')
      .map((file) => file.workspaceRelativePath)
      .sort((left, right) => left.localeCompare(right, 'en'))
  }
}

async function findRelocationPlan({
  workspaceRootPath,
  template,
  files
}: {
  workspaceRootPath: string
  template: TemplateCatalogPackage
  files: TemplateFile[]
}): Promise<MaterializationPlan> {
  const parent = template.source === 'tylina-slides' ? 'themes' : 'templates'
  const baseName = relocationBaseName(template)
  for (let attempt = 1; attempt <= MAX_RELOCATION_ATTEMPTS; attempt += 1) {
    const directory = attempt === 1 ? baseName : `${baseName}-${attempt}`
    const destination = normalizeDestination(posix.join(parent, directory))
    const plan = await planMaterialization({ workspaceRootPath, destination, files })
    if (plan.conflicts.length === 0) return plan
  }
  throw new Error('Unable to find a conflict-free template destination')
}

function relocationBaseName(template: TemplateCatalogPackage): string {
  if (template.source === 'typst-universe') {
    return requirePortableDirectoryName(template.name, 'Template package name')
  }
  const templatePath = normalizePortableRelativePath(
    template.template.path,
    'Template path',
    { allowRoot: true }
  )
  return requirePortableDirectoryName(
    templatePath === '.' ? template.name : posix.basename(templatePath),
    'Template directory name'
  )
}

function requirePortableDirectoryName(value: string, label: string): string {
  const normalized = normalizePortableRelativePath(value, label)
  if (normalized !== value || normalized.includes(posix.sep)) {
    throw new Error(`${label} must be one portable path segment: ${value}`)
  }
  return normalized
}

async function requireSafeTargetAncestors({
  workspaceRootPath,
  segments
}: {
  workspaceRootPath: string
  segments: string[]
}): Promise<void> {
  let currentPath = workspaceRootPath
  for (const segment of segments) {
    currentPath = join(currentPath, segment)
    const metadata = await lstat(currentPath).catch(missingAsNull)
    if (!metadata) return
    if (metadata.isSymbolicLink()) {
      throw new Error(`Template destination ancestor is a symbolic link: ${segment}`)
    }
    if (!metadata.isDirectory()) {
      throw new Error(`Template destination ancestor is not a directory: ${segment}`)
    }
    const canonicalPath = await realpath(currentPath)
    if (!isPathAtOrInside(workspaceRootPath, canonicalPath)) {
      throw new Error('Template destination is outside the workspace')
    }
  }
}

async function classifyTarget(
  sourcePath: string,
  targetPath: string
): Promise<PlannedTemplateFile['action']> {
  const metadata = await lstat(targetPath).catch(missingAsNull)
  if (!metadata) return 'create'
  if (metadata.isSymbolicLink() || !metadata.isFile()) return 'conflict'
  if (await filesEqual(sourcePath, targetPath)) return 'unchanged'
  return 'conflict'
}

async function applyMaterializationPlan(plan: MaterializationPlan): Promise<void> {
  if (plan.conflicts.length > 0) {
    throw new Error('Cannot apply a template plan with conflicts')
  }
  const createdFiles: string[] = []
  const createdDirectories: string[] = []
  try {
    for (const file of plan.files) {
      await requireSafeTargetAncestors({
        workspaceRootPath: plan.workspaceRootPath,
        segments: file.workspaceRelativePath.split(posix.sep).slice(0, -1)
      })
      if (file.action === 'unchanged') {
        if (await classifyTarget(file.sourcePath, file.targetPath) !== 'unchanged') {
          throw new Error(
            `Template target changed during materialization: ${file.workspaceRelativePath}`
          )
        }
        continue
      }
      await ensureTargetDirectory({
        workspaceRootPath: plan.workspaceRootPath,
        targetDirectoryPath: dirname(file.targetPath),
        createdDirectories
      })
      if (file.action === 'create') {
        await copyFile(file.sourcePath, file.targetPath, constants.COPYFILE_EXCL)
        createdFiles.push(file.targetPath)
      }
    }
  } catch (error) {
    await rollbackMaterialization({
      createdFiles,
      createdDirectories
    })
    throw error
  }
}

async function ensureTargetDirectory({
  workspaceRootPath,
  targetDirectoryPath,
  createdDirectories
}: {
  workspaceRootPath: string
  targetDirectoryPath: string
  createdDirectories: string[]
}): Promise<void> {
  const missing: string[] = []
  let candidate = targetDirectoryPath
  while (!(await lstat(candidate).catch(missingAsNull))) {
    missing.push(candidate)
    const parent = dirname(candidate)
    if (parent === candidate) throw new Error('Template destination parent is unavailable')
    candidate = parent
  }
  const parentMetadata = await lstat(candidate)
  if (parentMetadata.isSymbolicLink() || !parentMetadata.isDirectory()) {
    throw new Error('Template destination parent is not a safe directory')
  }
  if (!isPathAtOrInside(workspaceRootPath, await realpath(candidate))) {
    throw new Error('Template destination is outside the workspace')
  }
  for (const directoryPath of missing.reverse()) {
    await mkdir(directoryPath)
    createdDirectories.push(directoryPath)
    const metadata = await lstat(directoryPath)
    if (
      metadata.isSymbolicLink() ||
      !metadata.isDirectory() ||
      !isPathAtOrInside(workspaceRootPath, await realpath(directoryPath))
    ) {
      throw new Error('Template destination is not a safe workspace directory')
    }
  }
}

async function rollbackMaterialization({
  createdFiles,
  createdDirectories
}: {
  createdFiles: string[]
  createdDirectories: string[]
}): Promise<void> {
  for (const path of createdFiles.reverse()) {
    await unlink(path).catch(() => undefined)
  }
  for (const path of createdDirectories.reverse()) {
    await rmdir(path).catch(() => undefined)
  }
}

async function filesEqual(leftPath: string, rightPath: string): Promise<boolean> {
  const [left, right] = await Promise.all([stat(leftPath), stat(rightPath)])
  if (left.size !== right.size) return false
  if (left.size === 0) return true
  const [leftHash, rightHash] = await Promise.all([
    hashFile(leftPath),
    hashFile(rightPath)
  ])
  return leftHash === rightHash
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

function pathsForAction(
  plan: MaterializationPlan,
  action: PlannedTemplateFile['action']
): string[] {
  return plan.files
    .filter((file) => file.action === action)
    .map((file) => file.workspaceRelativePath)
    .sort((left, right) => left.localeCompare(right, 'en'))
}

function joinPortable(destination: string, relativePath: string): string {
  const normalized = normalizePortableRelativePath(relativePath, 'Template entrypoint')
  return destination === '.' ? normalized : posix.join(destination, normalized)
}

function sameSegments(left: string[], right: string[]): boolean {
  return left.length === right.length &&
    left.every((segment, index) => segment === right[index])
}

function isPathAtOrInside(rootPath: string, path: string): boolean {
  const relativePath = relative(rootPath, path)
  return !isAbsolute(relativePath) && !relativePath.split(sep).includes('..')
}

function missingAsNull(error: NodeJS.ErrnoException): null {
  if (error.code === 'ENOENT') return null
  throw error
}

function unavailable(
  spec: string,
  error: string,
  conflicts?: string[]
): TemplateMaterializationFailure {
  return {
    available: false,
    spec,
    error,
    ...(conflicts && conflicts.length > 0 ? { conflicts } : {})
  }
}

function formatError(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 8_192)
}
