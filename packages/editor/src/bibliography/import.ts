import { sha256 } from '@tylina/agent-tools/crypto'
import type { CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import {
  type BibliographyEntry,
  type BibliographyFileEntry,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { CitationMetadata } from '@tylina/editor-host/citation-metadata'
import {
  createWorkspacePathChild,
  createWorkspacePathParent,
  createWorkspacePathRelative
} from '@tylina/editor-host/workspace-path'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import {
  appendBibTeXEntry,
  createBibTeXEntry,
  findBibliographyDuplicate
} from './model'

const MAX_BIBLIOGRAPHY_FILES = 64
const MAX_BIBLIOGRAPHY_SOURCE_BYTES = 16 * 1024 * 1024

export type BibliographyIntelligence = Pick<TylinaApi['documentIntelligence'],
  'bibliographyEntries' | 'inspectBibliographyFile'>

export type CitationImportResult = {
  kind: 'added' | 'duplicate'
  entry: BibliographyEntry
  path: string
  active: boolean
  activationUnavailable?: boolean
  saved?: boolean
  declaration?: string
  duplicateReason?: 'doi' | 'arxiv'
}

export type CitationImportFailureCode =
  | 'too-many-files'
  | 'library-too-large'
  | 'workspace-changed'
  | 'key-exists'
  | 'parser-rejected'

export class CitationImportFailure extends Error {
  constructor(
    readonly code: CitationImportFailureCode,
    readonly detail?: string
  ) {
    super(code)
    this.name = 'CitationImportFailure'
  }
}

export async function importCitation({
  intelligence,
  owner,
  workspace,
  metadata,
  key,
  relativePath
}: {
  intelligence: BibliographyIntelligence
  owner: CanonicalFileOwner
  workspace: WorkspaceState
  metadata: CitationMetadata
  key: string
  relativePath: string
}): Promise<CitationImportResult> {
  const identity = owner.identity()
  const initial = owner.snapshot()
  const rootPath = initial.rootPath
  const targetPath = createWorkspacePathChild({ rootPath, relativePath })
  let paths = [...new Set([
    ...collectAbsoluteBibliographyPaths(initial),
    targetPath
  ])].sort()
  const materialized = new Set<string>()
  let before = initial

  // Materialization is deliberately sequential. Canonical admission updates one
  // shared workspace snapshot, so concurrent admissions could overwrite siblings.
  // Re-scan to a bounded fixed point because admitting one filesystem entry may
  // also reveal another bibliography that must participate in deduplication.
  while (true) {
    if (paths.length > MAX_BIBLIOGRAPHY_FILES) {
      throw new CitationImportFailure('too-many-files')
    }
    for (const path of paths) {
      if (materialized.has(path)) continue
      await owner.materialize(path)
      materialized.add(path)
      assertWorkspaceIdentity(owner, identity, rootPath)
    }
    before = owner.snapshot()
    const discovered = [...new Set([
      ...collectAbsoluteBibliographyPaths(before),
      targetPath
    ])].sort()
    if (discovered.every((path) => materialized.has(path))) {
      paths = discovered
      break
    }
    paths = discovered
  }
  const guard = captureImportSnapshot(before)

  const inspected = await inspectBibliographyFiles(intelligence, workspace, before, paths)
  const duplicate = findBibliographyDuplicate(
    inspected.flatMap(({ entries }) => entries),
    metadata,
    key
  )
  if (duplicate?.reason === 'key') {
    throw new CitationImportFailure('key-exists', key)
  }

  if (duplicate) {
    const duplicateFile = inspected.find(({ entries }) => entries.includes(duplicate.entry))!
    const compilation = await findCompiledEntry(
      intelligence,
      workspaceFromRecord(workspace, before),
      duplicate.entry.key
    )
    const compiled = compilation?.entry
    assertImportSnapshotCurrent(owner, identity, rootPath, guard, inspected)
    return {
      kind: 'duplicate',
      entry: compiled ?? duplicate.entry,
      path: duplicateFile.path,
      active: Boolean(compiled),
      duplicateReason: duplicate.reason,
      ...(!compilation ? { activationUnavailable: true } : {}),
      ...(compilation && !compiled
        ? { declaration: bibliographyDeclaration(workspace, duplicateFile.absolutePath) }
        : {})
    }
  }

  const existingSource = readBibliographySource(before, targetPath)
  const targetExists = Boolean(before.files[targetPath])
  const expectedSha256 = targetExists ? await sha256(existingSource) : null
  const nextSource = appendBibTeXEntry(existingSource, createBibTeXEntry(metadata, key))
  const parsed = await intelligence.inspectBibliographyFile({ workspace, source: nextSource })
  const added = parsed.entries.find((entry) => entry.key === key)
  if (!added) throw new CitationImportFailure('parser-rejected')

  const projected = projectBibliographyWorkspace(workspace, before, targetPath, nextSource)
  const compilation = await findCompiledEntry(intelligence, projected, key)
  const compiled = compilation?.entry
  // Compilation, parsing and hashing all yield. Recheck every inspected source
  // immediately before the single synchronous History transaction.
  assertImportSnapshotCurrent(owner, identity, rootPath, guard, inspected)
  owner.commit([{ path: targetPath, contents: nextSource, expectedSha256 }])

  let saved = false
  try { saved = await owner.persist() }
  catch { /* The canonical History transaction is already complete and must not be replayed. */ }
  return {
    kind: 'added',
    entry: compiled ?? added,
    path: relativePath,
    active: Boolean(compiled),
    saved,
    ...(!compilation ? { activationUnavailable: true } : {}),
    ...(compilation && !compiled
      ? { declaration: bibliographyDeclaration(workspace, targetPath) }
      : {})
  }
}

async function inspectBibliographyFiles(
  intelligence: BibliographyIntelligence,
  workspace: WorkspaceState,
  record: PersistedWorkspaceRecord,
  paths: string[]
): Promise<Array<InspectedBibliographyFile>> {
  const result: InspectedBibliographyFile[] = []
  let totalBytes = 0
  for (const absolutePath of paths) {
    const source = readBibliographySource(record, absolutePath)
    totalBytes += new TextEncoder().encode(source).length
    if (totalBytes > MAX_BIBLIOGRAPHY_SOURCE_BYTES) {
      throw new CitationImportFailure('library-too-large')
    }
    const inspection = await intelligence.inspectBibliographyFile({ workspace, source })
    result.push({
      path: createWorkspacePathRelative({ rootPath: record.rootPath, path: absolutePath })!,
      absolutePath,
      source,
      entries: inspection.entries
    })
  }
  return result
}

type InspectedBibliographyFile = {
  path: string
  absolutePath: string
  source: string
  entries: BibliographyFileEntry[]
}

function readBibliographySource(record: PersistedWorkspaceRecord, path: string): string {
  const text = record.files[path]?.contents
  if (text !== undefined) return text
  if (record.resources[path] || record.filePaths?.includes(path)) {
    throw new Error(`Bibliography file is not available as UTF-8 text: ${path}`)
  }
  return ''
}

function assertWorkspaceIdentity(
  owner: CanonicalFileOwner,
  identity: unknown,
  rootPath: string
): void {
  if (owner.identity() !== identity || owner.snapshot().rootPath !== rootPath || !owner.canEdit()) {
    throw new CitationImportFailure('workspace-changed')
  }
}

function assertImportSnapshotCurrent(
  owner: CanonicalFileOwner,
  identity: unknown,
  rootPath: string,
  expected: CitationImportSnapshot,
  inspected: readonly InspectedBibliographyFile[]
): void {
  assertWorkspaceIdentity(owner, identity, rootPath)
  const current = owner.snapshot()
  if (current.mainFilePath !== expected.mainFilePath ||
      current.rootAccess !== expected.rootAccess ||
      current.diskRevision !== expected.diskRevision ||
      !sameStrings(sortedPaths(current.filePaths), expected.filePaths) ||
      !sameTextFiles(current, expected) ||
      !sameResources(current, expected)) {
    throw new CitationImportFailure('workspace-changed')
  }
  for (const item of inspected) {
    if (readBibliographySource(current, item.absolutePath) !== item.source) {
      throw new CitationImportFailure('workspace-changed')
    }
  }
}

type CitationImportSnapshot = {
  mainFilePath: string | null
  rootAccess: PersistedWorkspaceRecord['rootAccess']
  diskRevision: string | undefined
  filePaths: string[]
  files: Map<string, string>
  resources: Map<string, { kind: string; contentsBase64: string | undefined }>
}

function captureImportSnapshot(record: PersistedWorkspaceRecord): CitationImportSnapshot {
  return {
    mainFilePath: record.mainFilePath,
    rootAccess: record.rootAccess,
    diskRevision: record.diskRevision,
    filePaths: sortedPaths(record.filePaths),
    files: new Map(Object.entries(record.files).map(([path, file]) => [path, file.contents])),
    resources: new Map(Object.entries(record.resources).map(([path, resource]) => [path, {
      kind: resource.kind,
      contentsBase64: resource.contentsBase64
    }]))
  }
}

function sameTextFiles(
  current: PersistedWorkspaceRecord,
  expected: CitationImportSnapshot
): boolean {
  const entries = Object.entries(current.files)
  return entries.length === expected.files.size &&
    entries.every(([path, file]) => expected.files.get(path) === file.contents)
}

function sameResources(
  current: PersistedWorkspaceRecord,
  expected: CitationImportSnapshot
): boolean {
  const entries = Object.entries(current.resources)
  return entries.length === expected.resources.size && entries.every(([path, resource]) => {
    const prior = expected.resources.get(path)
    return prior?.kind === resource.kind &&
      prior.contentsBase64 === resource.contentsBase64
  })
}

function sortedPaths(paths: readonly string[] | undefined): string[] {
  return [...(paths ?? [])].sort()
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

async function findCompiledEntry(
  intelligence: BibliographyIntelligence,
  workspace: WorkspaceState | null,
  key: string
): Promise<{ entry?: BibliographyEntry } | null> {
  if (!workspace) return null
  try {
    return {
      entry: (await intelligence.bibliographyEntries({ workspace }))
        .find((entry) => entry.key === key)
    }
  } catch {
    // Parsing remains useful while an unrelated Typst error is being fixed,
    // but insertion is withheld until a real compile proves the file is active.
    return null
  }
}

function workspaceFromRecord(
  template: WorkspaceState,
  record: PersistedWorkspaceRecord
): WorkspaceState | null {
  if (!record.mainFilePath) return null
  return {
    ...template,
    rootPath: record.rootPath,
    mainFilePath: record.mainFilePath,
    rootAccess: record.rootAccess,
    diskRevision: record.diskRevision,
    filePaths: record.filePaths,
    folders: record.folders,
    entryModes: record.entryModes,
    files: record.files,
    resources: record.resources
  }
}

function projectBibliographyWorkspace(
  template: WorkspaceState,
  record: PersistedWorkspaceRecord,
  path: string,
  source: string
): WorkspaceState | null {
  const current = workspaceFromRecord(template, record)
  if (!current) return null
  const resources = { ...current.resources }
  delete resources[path]
  return {
    ...current,
    sourceRevision: current.sourceRevision + 1,
    filePaths: [...new Set([...(current.filePaths ?? []), path])],
    files: { ...current.files, [path]: { path, contents: source } },
    resources
  }
}

function bibliographyDeclaration(workspace: WorkspaceState, bibliographyPath: string): string {
  const mainDirectory = createWorkspacePathParent(workspace.mainFilePath)
  const relativeToMain = createWorkspacePathRelative({
    rootPath: mainDirectory,
    path: bibliographyPath
  })
  const relativeFromRoot = createWorkspacePathRelative({
    rootPath: workspace.rootPath,
    path: bibliographyPath
  })
  if (relativeToMain === null && relativeFromRoot === null) {
    throw new Error('Bibliography path is outside the workspace')
  }
  return `#bibliography(${JSON.stringify(relativeToMain ?? `/${relativeFromRoot}`)})`
}

export function collectBibliographyPaths(
  workspace: Pick<PersistedWorkspaceRecord, 'rootPath' | 'filePaths' | 'files' | 'resources'>
): string[] {
  return collectAbsoluteBibliographyPaths(workspace)
    .map((path) => createWorkspacePathRelative({ rootPath: workspace.rootPath, path }))
    .filter((path): path is string => path !== null)
}

function collectAbsoluteBibliographyPaths(
  workspace: Pick<PersistedWorkspaceRecord,
    'rootPath' | 'filePaths' | 'files' | 'resources'>
): string[] {
  return [...new Set([
    ...(workspace.filePaths ?? []),
    ...Object.keys(workspace.files),
    ...Object.keys(workspace.resources)
  ])].filter((path) =>
    path.toLocaleLowerCase('en-US').endsWith('.bib') &&
    createWorkspacePathRelative({ rootPath: workspace.rootPath, path }) !== null
  ).sort()
}
