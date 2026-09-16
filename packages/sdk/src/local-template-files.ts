import { lstat, realpath } from 'node:fs/promises'
import { posix } from 'node:path'
import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
import { createNodeWorkspaceFileSystem, type createNodeWorkspaceFileCommands } from '@tylina/node-runtime/workspace'
import { isPathContained, scanTemplateDirectory } from '@tylina/templates/node/directory-scaffold'
import type { ResolvedTemplatePackage } from '@tylina/templates/node/types'
import { chooseTemplateMaterializationPlan, MAX_MATERIALIZED_TEMPLATE_FILES } from '@tylina/templates/materialization'
import { normalizePortableRelativePath, joinTemplatePath } from '@tylina/templates/paths'

/** Resolve only the selected template; publish through the same owner as all other disk edits. */
export async function materializeLocalTemplate(root: string, files: ReturnType<typeof createNodeWorkspaceFileCommands>,
  template: TemplateCatalogPackage, resolved: ResolvedTemplatePackage, destination?: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const [packageRoot, templateRoot, metadata] = await Promise.all([
    realpath(resolved.packageRootPath), realpath(resolved.templateRootPath), lstat(resolved.templateRootPath)
  ])
  if (!metadata.isDirectory() || metadata.isSymbolicLink() || !isPathContained(packageRoot, templateRoot)) {
    throw new Error('Template directory is outside its trusted package root')
  }
  const source = createNodeWorkspaceFileSystem(templateRoot), target = createNodeWorkspaceFileSystem(root)
  const inventory: { file: string; size: number; version?: string }[] = []
  let total = 0
  const discovered = await scanTemplateDirectory(templateRoot, [], { signal,
    maxFiles: MAX_MATERIALIZED_TEMPLATE_FILES, maxEntries: 4096, maxDepth: 32 })
  for (const entry of discovered) {
    const file = entry.relativeSegments.join(posix.sep)
    const metadata = await source.stat(file, signal)
    if (!metadata || metadata.kind !== 'file') throw new Error('Template changed during materialization')
    total += metadata.size ?? 0
    // The transaction also holds old/new bytes, so use its stricter 128 MB limit.
    if ((metadata.size ?? 0) > 64 * 1024 * 1024 || total > 64 * 1024 * 1024) {
      throw new Error('Template exceeds the standalone transaction budget')
    }
    inventory.push({ file, size: metadata.size ?? 0, version: metadata.version })
  }
  const entrypoint = normalizePortableRelativePath(resolved.entryPath, 'Template entrypoint')
  if (!inventory.some(({ file }) => file === entrypoint)) throw new Error('Template entrypoint does not exist')
  const contents: { file: string; bytes: Uint8Array<ArrayBuffer> }[] = []
  for (const entry of inventory) {
    const data = await source.readFile(entry.file, signal)
    if (!data || data.bytes.length !== entry.size || data.version !== entry.version) throw new Error('Template changed during materialization')
    contents.push({ file: entry.file, bytes: Uint8Array.from(data.bytes) })
  }
  const { plan, relocated, avoidedConflicts } = await chooseTemplateMaterializationPlan({ template, destination,
    async planAt(destination) {
      const conflicts: string[] = [], unchanged: string[] = [], changes = []
      for (const entry of contents) {
        const file = joinTemplatePath(destination, entry.file)
        let blockedParent = false
        const segments = file.split(posix.sep)
        for (let depth = 1; depth < segments.length; depth++) {
          const parent = await target.stat(segments.slice(0, depth).join(posix.sep), signal)
          if (!parent) break
          if (parent.kind !== 'directory') { blockedParent = true; break }
        }
        if (blockedParent) { conflicts.push(file); continue }
        const existing = await target.stat(file, signal)
        if (existing && (existing.kind !== 'file' || existing.size !== entry.bytes.length)) { conflicts.push(file); continue }
        const previous = existing ? await files.read(file, signal) : null
        if (previous && !sameBytes(previous.bytes, entry.bytes)) { conflicts.push(file); continue }
        if (previous) unchanged.push(file)
        // Include unchanged files in preflight: a concurrent edit must not invalidate the selected template silently.
        changes.push({ file, bytes: entry.bytes, expectedVersion: previous?.version ?? null })
      }
      return { destination, conflicts, unchanged, changes }
    }
  })
  await files.apply(plan.changes, signal)
  return { available: true as const, template: { source: template.source, spec: template.spec, name: template.name, version: template.version },
    destination: plan.destination, entrypoint: joinTemplatePath(plan.destination, entrypoint), relocated,
    createdFiles: plan.changes.map(({ file }) => file).filter((file) => !plan.unchanged.includes(file)),
    unchangedFiles: plan.unchanged, avoidedConflicts }
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false
  }
  return true
}
