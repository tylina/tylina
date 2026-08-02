import { createHash, randomUUID } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import {
  DOCUMENT_NODE_KINDS,
  createWorkspaceState,
  type DocumentNode,
  type DocumentNodeKind,
  type WorkspaceDiagnostic,
  type WorkspaceState
} from '@tylina/document-intelligence'

import type {
  DocumentIntelligenceService
} from '../document-intelligence/service'
import {
  createCachedTemplateCatalogLoader,
  listTylinaMcpTemplates,
  type LoadTemplateCatalog,
  type TylinaMcpTemplateListRequest,
  type TylinaMcpTemplateListResult
} from './tylina-mcp-templates'
import {
  type ReadTylinaMcpSkillResource,
  type TylinaMcpSkillResourceResult
} from './tylina-mcp-skills'

const MAX_WORKSPACE_FILES = 20_000
const MAX_ERROR_LENGTH = 8_192
const MAX_MCP_DIAGNOSTICS = 100
const MAX_MCP_DIAGNOSTIC_MESSAGE_LENGTH = 4_096
const MAX_MCP_DIAGNOSTIC_HINTS = 8
const MAX_MCP_DIAGNOSTIC_HINT_LENGTH = 2_048
const MAX_MCP_OUTLINE_HEADINGS = 256
const MAX_MCP_OUTLINE_TITLE_LENGTH = 256
const MAX_MCP_SEMANTIC_TARGETS = 256
const MAX_MCP_SEMANTIC_TARGET_PREVIEW_LENGTH = 256
const MAX_MCP_SOURCE_FILE_LENGTH = 4_096
export const DEFAULT_MCP_SEMANTIC_TARGET_KINDS = [
  'heading',
  'bulletItem',
  'numberedItem',
  'termItem',
  'equation',
  'figure',
  'table',
  'raw',
  'binding',
  'rule',
  'import',
  'include',
  'code',
  'error'
] as const satisfies readonly DocumentNodeKind[]
export const DEFAULT_MCP_PAGE_PPI = 144
export const MIN_MCP_PAGE_PPI = 36
export const MAX_MCP_PAGE_PPI = 288
export const DEFAULT_MCP_OVERVIEW_PAGE_COUNT = 6
export const MAX_MCP_OVERVIEW_PAGE_COUNT = 8
export const DEFAULT_MCP_OVERVIEW_PPI = 48
export const MIN_MCP_OVERVIEW_PPI = 36
export const MAX_MCP_OVERVIEW_PPI = 72

export interface TylinaMcpWorkspaceInfo {
  root: string
  mainFile: string | null
  mainFileAvailable: boolean
  sourceFileCount: number
  resourceFileCount: number
}

export interface TylinaMcpValidationResult {
  valid: boolean
  mainFile: string | null
  error?: string
  diagnostics?: TylinaMcpDiagnostic[]
  diagnosticCount?: number
  diagnosticsTruncated?: boolean
}

export interface TylinaMcpDiagnostic {
  severity: 'error' | 'warning'
  message: string
  hints?: string[]
  location?: {
    file: string
    /** One-based source position for Agent-facing output. */
    start: { line: number; column: number }
    /** One-based source position for Agent-facing output. */
    end: { line: number; column: number }
  }
}

export interface TylinaMcpRenderSummary extends TylinaMcpValidationResult {
  pageCount?: number
  pages?: Array<{
    page: number
    width: number
    height: number
  }>
}

export interface TylinaMcpOutlineHeading {
  level: number
  title: string
  location: {
    file: string
    /** One-based source position for Agent-facing output. */
    start: { line: number; column: number }
    /** One-based source position for Agent-facing output. */
    end: { line: number; column: number }
  }
}

export interface TylinaMcpDocumentOutline {
  valid: true
  mainFile: string
  mainFileSha256: string
  scope: 'main-file'
  headingCount: number
  headings: TylinaMcpOutlineHeading[]
  headingsTruncated?: boolean
}

export type TylinaMcpDocumentOutlineResult =
  | TylinaMcpDocumentOutline
  | TylinaMcpRenderPageFailure

export interface TylinaMcpSemanticTarget {
  kind: DocumentNodeKind
  preview: string
  heading?: {
    level: number
    title: string
  }
  location: {
    file: string
    /** One-based source position for Agent-facing output. */
    start: { line: number; column: number }
    /** One-based source position for Agent-facing output. */
    end: { line: number; column: number }
  }
}

export interface TylinaMcpSemanticTargets {
  valid: true
  mainFile: string
  mainFileSha256: string
  sourceFile: string
  sourceFileSha256: string
  scope: 'source-file'
  targetCount: number
  targets: TylinaMcpSemanticTarget[]
  targetsTruncated?: boolean
}

export type TylinaMcpSemanticTargetsResult =
  | TylinaMcpSemanticTargets
  | TylinaMcpRenderPageFailure

export interface TylinaMcpRenderedPage {
  valid: true
  mainFile: string
  mainFileSha256: string
  page: number
  ppi: number
  pageSizePoints: {
    width: number
    height: number
  }
  imageSizePixels: {
    width: number
    height: number
  }
  mimeType: 'image/png'
  imageSha256: string
  pngBase64: string
}

export interface TylinaMcpRenderPageFailure extends TylinaMcpValidationResult {
  valid: false
  error: string
}

export type TylinaMcpRenderPageResult =
  | TylinaMcpRenderedPage
  | TylinaMcpRenderPageFailure

export interface TylinaMcpRenderedOverview {
  valid: true
  mainFile: string
  mainFileSha256: string
  totalPageCount: number
  startPage: number
  requestedPageCount: number
  returnedPageCount: number
  ppi: number
  nextStartPage?: number
  pages: Array<{
    page: number
    pageSizePoints: { width: number; height: number }
    imageSizePixels: { width: number; height: number }
    mimeType: 'image/png'
    imageSha256: string
    pngBase64: string
  }>
}

export type TylinaMcpRenderOverviewResult =
  | TylinaMcpRenderedOverview
  | TylinaMcpRenderPageFailure

export interface TylinaMcpToolService {
  workspaceInfo(): Promise<TylinaMcpWorkspaceInfo>
  validateDocument(): Promise<TylinaMcpValidationResult>
  documentOutline(): Promise<TylinaMcpDocumentOutlineResult>
  semanticTargets(request: {
    file?: string
    kinds?: DocumentNodeKind[]
  }): Promise<TylinaMcpSemanticTargetsResult>
  listTemplates(
    request: TylinaMcpTemplateListRequest
  ): Promise<TylinaMcpTemplateListResult>
  readSkillResource(request: { path: string }): Promise<TylinaMcpSkillResourceResult>
  renderSummary(): Promise<TylinaMcpRenderSummary>
  renderOverview(request: {
    startPage: number
    pageCount: number
    ppi: number
  }): Promise<TylinaMcpRenderOverviewResult>
  renderPage(request: { page: number; ppi: number }): Promise<TylinaMcpRenderPageResult>
  dispose(): void
}

export function createTylinaMcpToolService({
  rootPath,
  mainFilePath,
  intelligence,
  loadTemplateCatalog,
  readSkillResource
}: {
  rootPath: string
  mainFilePath: string | null
  intelligence: DocumentIntelligenceService
  loadTemplateCatalog?: LoadTemplateCatalog
  readSkillResource?: ReadTylinaMcpSkillResource
}): TylinaMcpToolService {
  const cachedTemplateCatalog = createCachedTemplateCatalogLoader({
    ...(loadTemplateCatalog ? { loadCatalog: loadTemplateCatalog } : {})
  })
  const loadSkillResource = readSkillResource ?? (async ({ path }) => ({
    available: false as const,
    path,
    error: 'Packaged Skill resources are unavailable'
  }))
  return {
    async workspaceInfo() {
      const snapshot = await loadWorkspaceSnapshot({
        rootPath,
        mainFilePath
      })
      return {
        root: rootPath,
        mainFile: snapshot.mainFileRelativePath,
        mainFileAvailable: snapshot.workspace !== null,
        sourceFileCount: snapshot.sourceFileCount,
        resourceFileCount: snapshot.resourceFileCount
      }
    },

    listTemplates(request) {
      return listTylinaMcpTemplates({
        loadCatalog: cachedTemplateCatalog,
        request
      })
    },

    readSkillResource(request) {
      return loadSkillResource(request)
    },

    async validateDocument() {
      const snapshot = await loadWorkspaceSnapshot({
        rootPath,
        mainFilePath
      })
      if (!snapshot.workspace) {
        return missingMainResult(snapshot.mainFileRelativePath)
      }
      try {
        const validation = await intelligence.validateWorkspace({
          workspace: snapshot.workspace
        })
        const diagnostics = createMcpDiagnostics(
          rootPath,
          validation.diagnostics ?? []
        )
        const diagnosticCount =
          validation.diagnosticCount ?? validation.diagnostics?.length ?? 0
        const diagnosticsTruncated =
          validation.diagnosticsTruncated === true ||
          diagnosticCount > diagnostics.length ||
          validation.diagnostics?.some((diagnostic) =>
            diagnostic.message.length > MAX_MCP_DIAGNOSTIC_MESSAGE_LENGTH ||
            (diagnostic.hints?.length ?? 0) > MAX_MCP_DIAGNOSTIC_HINTS ||
            diagnostic.hints?.some(
              (hint) => hint.length > MAX_MCP_DIAGNOSTIC_HINT_LENGTH
            )
          ) === true
        return {
          valid: validation.valid,
          mainFile: snapshot.mainFileRelativePath,
          ...(validation.error
            ? { error: boundedText(validation.error, MAX_ERROR_LENGTH) }
            : {}),
          ...(diagnostics.length > 0 ? { diagnostics } : {}),
          ...(diagnosticCount > 0 ? { diagnosticCount } : {}),
          ...(diagnosticsTruncated ? { diagnosticsTruncated: true } : {})
        }
      } catch (error) {
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      }
    },

    async documentOutline() {
      const snapshot = await loadWorkspaceSnapshot({
        rootPath,
        mainFilePath
      })
      if (
        !snapshot.workspace ||
        !snapshot.mainFileRelativePath ||
        !snapshot.mainFileSha256 ||
        !mainFilePath
      ) {
        return missingMainResult(snapshot.mainFileRelativePath)
      }
      try {
        const nodes = await intelligence.documentNodes({
          workspace: snapshot.workspace,
          filePath: mainFilePath
        })
        const { headingCount, headings } = createMcpOutlineHeadings(
          rootPath,
          nodes
        )
        return {
          valid: true,
          mainFile: snapshot.mainFileRelativePath,
          mainFileSha256: snapshot.mainFileSha256,
          scope: 'main-file',
          headingCount,
          headings,
          ...(headingCount > headings.length
            ? { headingsTruncated: true }
            : {})
        }
      } catch (error) {
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      }
    },

    async semanticTargets({ file, kinds }) {
      const mainFileRelativePath = mainFilePath
        ? createDisplayRelativePath(rootPath, mainFilePath)
        : null
      try {
        const sourceFilePath = resolveMcpSourceFilePath({
          rootPath,
          mainFilePath,
          file
        })
        const snapshot = await loadWorkspaceSnapshot({
          rootPath,
          mainFilePath,
          materializedSourceFilePath: sourceFilePath
        })
        if (
          !snapshot.workspace ||
          !snapshot.mainFileRelativePath ||
          !snapshot.mainFileSha256
        ) {
          return missingMainResult(snapshot.mainFileRelativePath)
        }
        const source = snapshot.workspace.files[sourceFilePath]?.contents
        if (source === undefined) {
          throw new Error('The requested Typst source was not materialized')
        }
        const requestedKinds = normalizeSemanticTargetKinds(kinds)
        const nodes = await intelligence.documentNodes({
          workspace: snapshot.workspace,
          filePath: sourceFilePath
        })
        const { targetCount, targets } = createMcpSemanticTargets({
          rootPath,
          sourceFilePath,
          nodes,
          requestedKinds
        })
        return {
          valid: true,
          mainFile: snapshot.mainFileRelativePath,
          mainFileSha256: snapshot.mainFileSha256,
          sourceFile: createDisplayRelativePath(rootPath, sourceFilePath),
          sourceFileSha256: sha256(source),
          scope: 'source-file',
          targetCount,
          targets,
          ...(targetCount > targets.length
            ? { targetsTruncated: true }
            : {})
        }
      } catch (error) {
        return {
          valid: false,
          mainFile: mainFileRelativePath,
          error: formatToolError(error)
        }
      }
    },

    async renderSummary() {
      const snapshot = await loadWorkspaceSnapshot({
        rootPath,
        mainFilePath
      })
      if (!snapshot.workspace) {
        return missingMainResult(snapshot.mainFileRelativePath)
      }
      try {
        const summary = await intelligence.renderPageSummary({
          workspace: snapshot.workspace
        })
        return {
          valid: true,
          mainFile: snapshot.mainFileRelativePath,
          pageCount: summary.pages.length,
          pages: summary.pages.map((page) => ({
            page: page.pageIndex + 1,
            width: page.pageSize.width,
            height: page.pageSize.height
          }))
        }
      } catch (error) {
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      }
    },

    async renderOverview({ startPage, pageCount, ppi }) {
      requireOverviewRequest({ startPage, pageCount, ppi })
      const snapshot = await loadWorkspaceSnapshot({
        rootPath,
        mainFilePath
      })
      if (
        !snapshot.workspace ||
        !snapshot.mainFileRelativePath ||
        !snapshot.mainFileSha256
      ) {
        return missingMainResult(snapshot.mainFileRelativePath)
      }
      try {
        const overview = await intelligence.renderPngOverview({
          workspace: snapshot.workspace,
          startPageIndex: startPage - 1,
          pageCount,
          ppi
        })
        const pages = overview.pages.map((page) => {
          const pngBytes = Buffer.from(page.pngBase64, 'base64')
          return {
            page: page.pageIndex + 1,
            pageSizePoints: {
              width: page.pageSize.width,
              height: page.pageSize.height
            },
            imageSizePixels: {
              width: page.pixelWidth,
              height: page.pixelHeight
            },
            mimeType: 'image/png' as const,
            imageSha256: sha256(pngBytes),
            pngBase64: page.pngBase64
          }
        })
        const lastPage = pages.at(-1)?.page ?? startPage - 1
        return {
          valid: true,
          mainFile: snapshot.mainFileRelativePath,
          mainFileSha256: snapshot.mainFileSha256,
          totalPageCount: overview.totalPageCount,
          startPage,
          requestedPageCount: pageCount,
          returnedPageCount: pages.length,
          ppi,
          ...(lastPage < overview.totalPageCount
            ? { nextStartPage: lastPage + 1 }
            : {}),
          pages
        }
      } catch (error) {
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      }
    },

    async renderPage({ page, ppi }) {
      requirePageRequest({ page, ppi })
      const snapshot = await loadWorkspaceSnapshot({
        rootPath,
        mainFilePath
      })
      if (
        !snapshot.workspace ||
        !snapshot.mainFileRelativePath ||
        !snapshot.mainFileSha256
      ) {
        return missingMainResult(snapshot.mainFileRelativePath)
      }
      try {
        const rendered = await intelligence.renderPngPage({
          workspace: snapshot.workspace,
          pageIndex: page - 1,
          ppi
        })
        const pngBytes = Buffer.from(rendered.pngBase64, 'base64')
        return {
          valid: true,
          mainFile: snapshot.mainFileRelativePath,
          mainFileSha256: snapshot.mainFileSha256,
          page: rendered.pageIndex + 1,
          ppi: rendered.ppi,
          pageSizePoints: {
            width: rendered.pageSize.width,
            height: rendered.pageSize.height
          },
          imageSizePixels: {
            width: rendered.pixelWidth,
            height: rendered.pixelHeight
          },
          mimeType: 'image/png',
          imageSha256: sha256(pngBytes),
          pngBase64: rendered.pngBase64
        }
      } catch (error) {
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      }
    },

    dispose() {
      intelligence.dispose?.()
    }
  }
}

interface WorkspaceSnapshot {
  workspace: WorkspaceState | null
  mainFileRelativePath: string | null
  mainFileSha256: string | null
  sourceFileCount: number
  resourceFileCount: number
}

async function loadWorkspaceSnapshot({
  rootPath,
  mainFilePath,
  materializedSourceFilePath = mainFilePath
}: {
  rootPath: string
  mainFilePath: string | null
  materializedSourceFilePath?: string | null
}): Promise<WorkspaceSnapshot> {
  const filePaths = await collectWorkspaceFilePaths(rootPath)
  const sourceFileCount = filePaths.filter(
    (path) => extname(path).toLocaleLowerCase() === '.typ'
  ).length
  const mainFileRelativePath = mainFilePath
    ? createDisplayRelativePath(rootPath, mainFilePath)
    : null
  if (!mainFilePath) {
    return {
      workspace: null,
      mainFileRelativePath,
      mainFileSha256: null,
      sourceFileCount,
      resourceFileCount: filePaths.length - sourceFileCount
    }
  }
  const mainFileAvailable = filePaths.includes(mainFilePath)
  if (!mainFileAvailable) {
    return {
      workspace: null,
      mainFileRelativePath,
      mainFileSha256: null,
      sourceFileCount,
      resourceFileCount: filePaths.length - sourceFileCount
    }
  }
  if (
    materializedSourceFilePath &&
    (
      extname(materializedSourceFilePath).toLocaleLowerCase() !== '.typ' ||
      !filePaths.includes(materializedSourceFilePath)
    )
  ) {
    throw new Error('The requested Typst source is not a workspace file')
  }
  const sourcePaths = [...new Set([
    mainFilePath,
    ...(materializedSourceFilePath ? [materializedSourceFilePath] : [])
  ])]
  const sourceEntries = await Promise.all(sourcePaths.map(async (path) => [
    path,
    await readFile(path, 'utf8')
  ] as const))
  const files = Object.fromEntries(sourceEntries)
  const mainSource = files[mainFilePath]
  return {
    workspace: createWorkspaceState({
      rootPath,
      mainFilePath,
      rootAccess: 'filesystem',
      diskRevision: randomUUID(),
      filePaths,
      files
    }),
    mainFileRelativePath,
    mainFileSha256: sha256(mainSource),
    sourceFileCount,
    resourceFileCount: filePaths.length - sourceFileCount
  }
}

async function collectWorkspaceFilePaths(rootPath: string): Promise<string[]> {
  const root = await stat(rootPath)
  if (!root.isDirectory()) throw new Error('Tylina MCP workspace root is not a directory')
  const paths: string[] = []
  const pending = [rootPath]
  while (pending.length > 0) {
    const directoryPath = pending.pop()
    if (!directoryPath) break
    const entries = await readdir(directoryPath, { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name, 'en'))
    for (const entry of entries) {
      const path = join(directoryPath, entry.name)
      if (entry.isDirectory()) {
        pending.push(path)
      } else if (entry.isFile()) {
        paths.push(path)
        if (paths.length > MAX_WORKSPACE_FILES) {
          throw new Error(
            `Tylina MCP workspace contains more than ${MAX_WORKSPACE_FILES} files`
          )
        }
      }
    }
  }
  return paths.sort((left, right) => left.localeCompare(right, 'en'))
}

function createDisplayRelativePath(rootPath: string, path: string): string {
  const relativePath = relative(rootPath, path)
  return sep === '/' ? relativePath : relativePath.split(sep).join('/')
}

function createMcpDiagnostics(
  rootPath: string,
  diagnostics: WorkspaceDiagnostic[]
): TylinaMcpDiagnostic[] {
  return diagnostics.slice(0, MAX_MCP_DIAGNOSTICS).map((diagnostic) => ({
    severity: diagnostic.severity,
    message: boundedText(
      diagnostic.message,
      MAX_MCP_DIAGNOSTIC_MESSAGE_LENGTH
    ),
    ...(diagnostic.hints?.length
      ? {
          hints: diagnostic.hints
            .slice(0, MAX_MCP_DIAGNOSTIC_HINTS)
            .map((hint) => boundedText(hint, MAX_MCP_DIAGNOSTIC_HINT_LENGTH))
        }
      : {}),
    ...(diagnostic.range
      ? {
          location: {
            file: createDisplayRelativePath(rootPath, diagnostic.range.filePath),
            start: {
              line: diagnostic.range.start.line + 1,
              column: diagnostic.range.start.column + 1
            },
            end: {
              line: diagnostic.range.end.line + 1,
              column: diagnostic.range.end.column + 1
            }
          }
        }
      : {})
  }))
}

function createMcpOutlineHeadings(
  rootPath: string,
  nodes: DocumentNode[]
): {
  headingCount: number
  headings: TylinaMcpOutlineHeading[]
} {
  const headings: TylinaMcpOutlineHeading[] = []
  let headingCount = 0
  const pending = [...nodes].reverse()
  while (pending.length > 0) {
    const node = pending.pop()
    if (!node) break
    for (let index = node.children.length - 1; index >= 0; index -= 1) {
      pending.push(node.children[index])
    }
    if (node.kind !== 'heading') continue
    if (!node.heading) {
      throw new Error('Tinymist did not return metadata for a heading node')
    }
    headingCount += 1
    if (headings.length >= MAX_MCP_OUTLINE_HEADINGS) continue
    headings.push({
      level: node.heading.level,
      title: boundedText(node.heading.title, MAX_MCP_OUTLINE_TITLE_LENGTH),
      location: {
        file: createDisplayRelativePath(rootPath, node.range.filePath),
        start: {
          line: node.range.start.line + 1,
          column: node.range.start.column + 1
        },
        end: {
          line: node.range.end.line + 1,
          column: node.range.end.column + 1
        }
      }
    })
  }
  return { headingCount, headings }
}

function createMcpSemanticTargets({
  rootPath,
  sourceFilePath,
  nodes,
  requestedKinds
}: {
  rootPath: string
  sourceFilePath: string
  nodes: DocumentNode[]
  requestedKinds: ReadonlySet<DocumentNodeKind>
}): {
  targetCount: number
  targets: TylinaMcpSemanticTarget[]
} {
  const targets: TylinaMcpSemanticTarget[] = []
  let targetCount = 0
  const pending = [...nodes].reverse()
  while (pending.length > 0) {
    const node = pending.pop()
    if (!node) break
    for (let index = node.children.length - 1; index >= 0; index -= 1) {
      pending.push(node.children[index])
    }
    if (!requestedKinds.has(node.kind)) continue
    if (node.range.filePath !== sourceFilePath) {
      throw new Error('Tinymist returned a semantic target from another source file')
    }
    targetCount += 1
    if (targets.length >= MAX_MCP_SEMANTIC_TARGETS) continue
    targets.push({
      kind: node.kind,
      preview: boundedText(
        node.preview,
        MAX_MCP_SEMANTIC_TARGET_PREVIEW_LENGTH
      ),
      ...(node.heading
        ? {
            heading: {
              level: node.heading.level,
              title: boundedText(
                node.heading.title,
                MAX_MCP_OUTLINE_TITLE_LENGTH
              )
            }
          }
        : {}),
      location: {
        file: createDisplayRelativePath(rootPath, node.range.filePath),
        start: {
          line: node.range.start.line + 1,
          column: node.range.start.column + 1
        },
        end: {
          line: node.range.end.line + 1,
          column: node.range.end.column + 1
        }
      }
    })
  }
  return { targetCount, targets }
}

function normalizeSemanticTargetKinds(
  kinds: DocumentNodeKind[] | undefined
): ReadonlySet<DocumentNodeKind> {
  const requested = kinds ?? [...DEFAULT_MCP_SEMANTIC_TARGET_KINDS]
  if (
    requested.some((kind) => !DOCUMENT_NODE_KINDS.includes(kind)) ||
    requested.length > DOCUMENT_NODE_KINDS.length
  ) {
    throw new Error('Tylina MCP semantic target kinds are invalid')
  }
  return new Set(requested)
}

function resolveMcpSourceFilePath({
  rootPath,
  mainFilePath,
  file
}: {
  rootPath: string
  mainFilePath: string | null
  file: string | undefined
}): string {
  if (!mainFilePath) {
    throw new Error('This workspace does not have a main Typst file.')
  }
  if (file === undefined) return mainFilePath
  if (
    file.length < 1 ||
    file.length > MAX_MCP_SOURCE_FILE_LENGTH ||
    isAbsolute(file)
  ) {
    throw new Error('Tylina MCP source file must be a workspace-relative path')
  }
  return resolve(rootPath, file)
}

function missingMainResult(
  mainFile: string | null
): TylinaMcpRenderPageFailure {
  return {
    valid: false,
    mainFile,
    error: mainFile
      ? 'The configured main Typst file is not available.'
      : 'This workspace does not have a main Typst file.'
  }
}

function requirePageRequest({ page, ppi }: { page: number; ppi: number }): void {
  if (!Number.isInteger(page) || page < 1) {
    throw new Error('Tylina MCP page must be a positive integer')
  }
  if (
    !Number.isInteger(ppi) ||
    ppi < MIN_MCP_PAGE_PPI ||
    ppi > MAX_MCP_PAGE_PPI
  ) {
    throw new Error(
      `Tylina MCP PPI must be an integer between ${MIN_MCP_PAGE_PPI} and ${MAX_MCP_PAGE_PPI}`
    )
  }
}

function requireOverviewRequest({
  startPage,
  pageCount,
  ppi
}: {
  startPage: number
  pageCount: number
  ppi: number
}): void {
  if (!Number.isInteger(startPage) || startPage < 1) {
    throw new Error('Tylina MCP overview start page must be a positive integer')
  }
  if (
    !Number.isInteger(pageCount) ||
    pageCount < 1 ||
    pageCount > MAX_MCP_OVERVIEW_PAGE_COUNT
  ) {
    throw new Error(
      `Tylina MCP overview page count must be between 1 and ${MAX_MCP_OVERVIEW_PAGE_COUNT}`
    )
  }
  if (
    !Number.isInteger(ppi) ||
    ppi < MIN_MCP_OVERVIEW_PPI ||
    ppi > MAX_MCP_OVERVIEW_PPI
  ) {
    throw new Error(
      `Tylina MCP overview PPI must be an integer between ${MIN_MCP_OVERVIEW_PPI} and ${MAX_MCP_OVERVIEW_PPI}`
    )
  }
}

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex')
}

function formatToolError(error: unknown): string {
  return boundedText(
    error instanceof Error ? error.message : String(error),
    MAX_ERROR_LENGTH
  )
}

function boundedText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value
  let end = maxLength - 1
  const lastCodeUnit = value.charCodeAt(end - 1)
  if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff) end -= 1
  return `${value.slice(0, end)}…`
}
