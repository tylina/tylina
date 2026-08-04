import { createHash } from 'node:crypto'
import { extname } from 'node:path'

import {
  DOCUMENT_NODE_KINDS,
  type DocumentNode,
  type DocumentNodeKind,
  type WorkspaceDiagnostic
} from '@tylina/document-intelligence'

import type {
  DocumentIntelligenceService
} from '../document-intelligence/service'
import {
  inspectTylinaMcpTemplate,
  listTylinaMcpTemplates,
  type InspectTemplate,
  type LoadTemplateCatalog,
  type TylinaMcpTemplateInspectRequest,
  type TylinaMcpTemplateInspectionResult,
  type TylinaMcpTemplateListRequest,
  type TylinaMcpTemplateListResult
} from './tylina-mcp-templates'
import {
  type ReadTylinaMcpSkillResource,
  type TylinaMcpSkillResourceResult
} from './tylina-mcp-skills'
import type {
  TylinaMcpAppControlClient
} from './tylina-mcp-app-control'
import type {
  TylinaMcpExportFormat
} from '../../shared/tylina-mcp-control'
import {
  createTylinaMcpDisplayRelativePath,
  loadTylinaMcpWorkspaceSnapshot,
  resolveTylinaMcpSourceFilePath,
  resolveTylinaMcpWorkspaceRelativePath
} from './tylina-mcp-workspace-snapshot'

const MAX_ERROR_LENGTH = 8_192
const MAX_MCP_DIAGNOSTICS = 100
const MAX_MCP_DIAGNOSTIC_MESSAGE_LENGTH = 4_096
const MAX_MCP_DIAGNOSTIC_HINTS = 8
const MAX_MCP_DIAGNOSTIC_HINT_LENGTH = 2_048
const MAX_MCP_OUTLINE_HEADINGS = 256
const MAX_MCP_OUTLINE_TITLE_LENGTH = 256
const MAX_MCP_SEMANTIC_TARGETS = 256
const MAX_MCP_SEMANTIC_TARGET_PREVIEW_LENGTH = 256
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

export interface TylinaMcpSetMainFileResult {
  valid: true
  previousMainFile: string | null
  mainFile: string
}

export interface TylinaMcpExportDocumentResult {
  format: TylinaMcpExportFormat
  mainFile: string
  paths: string[]
}

export interface TylinaMcpToolRuntimeResult {
  workspaceRoot: string
  skillsRoot: string | null
  status: 'ready' | 'installing' | 'failed' | 'unavailable'
  uvExecutable?: string
  uvSource?: 'system' | 'managed'
  environment: Record<string, string>
  message?: string
  retryable?: boolean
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
  toolRuntime(request?: { retry?: boolean }): Promise<TylinaMcpToolRuntimeResult>
  setMainFile(request: { file: string }): Promise<TylinaMcpSetMainFileResult>
  exportDocument(request: {
    format: TylinaMcpExportFormat
    destination: string
    overwrite: boolean
    ppi: number
  }): Promise<TylinaMcpExportDocumentResult>
  validateDocument(): Promise<TylinaMcpValidationResult>
  documentOutline(): Promise<TylinaMcpDocumentOutlineResult>
  semanticTargets(request: {
    file?: string
    kinds?: DocumentNodeKind[]
  }): Promise<TylinaMcpSemanticTargetsResult>
  listTemplates(
    request: TylinaMcpTemplateListRequest
  ): Promise<TylinaMcpTemplateListResult>
  inspectTemplate(
    request: TylinaMcpTemplateInspectRequest
  ): Promise<TylinaMcpTemplateInspectionResult>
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

type TylinaMcpToolAppControl = Omit<
  TylinaMcpAppControlClient,
  'listTemplates' | 'inspectTemplate'
> & Partial<Pick<
  TylinaMcpAppControlClient,
  'listTemplates' | 'inspectTemplate'
>>

export function createTylinaMcpToolService({
  rootPath,
  mainFilePath,
  intelligence,
  loadTemplateCatalog,
  inspectTemplate,
  readSkillResource,
  appControl,
  skillsRootPath = null
}: {
  rootPath: string
  mainFilePath: string | null
  intelligence: DocumentIntelligenceService
  loadTemplateCatalog?: LoadTemplateCatalog
  inspectTemplate?: InspectTemplate
  readSkillResource?: ReadTylinaMcpSkillResource
  appControl?: TylinaMcpToolAppControl
  skillsRootPath?: string | null
}): TylinaMcpToolService {
  const loadSkillResource = readSkillResource ?? (async ({ path }) => ({
    available: false as const,
    path,
    error: 'Packaged Skill resources are unavailable'
  }))
  let selectedMainFilePath = mainFilePath
  const readCurrentMainFilePath = async (): Promise<string | null> => {
    if (!appControl) return selectedMainFilePath
    const current = await appControl.getCurrentMainFile()
    selectedMainFilePath = current.mainFile
      ? resolveTylinaMcpWorkspaceRelativePath(rootPath, current.mainFile)
      : null
    return selectedMainFilePath
  }
  const loadCurrentSnapshot = async () => loadTylinaMcpWorkspaceSnapshot({
    rootPath,
    mainFilePath: await readCurrentMainFilePath(),
    sha256
  })
  return {
    async workspaceInfo() {
      const snapshot = await loadCurrentSnapshot()
      return {
        root: rootPath,
        mainFile: snapshot.mainFileRelativePath,
        mainFileAvailable: snapshot.workspace !== null,
        sourceFileCount: snapshot.sourceFileCount,
        resourceFileCount: snapshot.resourceFileCount
      }
    },

    async toolRuntime({ retry = false } = {}) {
      if (!appControl?.toolRuntime) {
        return {
          workspaceRoot: rootPath,
          skillsRoot: skillsRootPath,
          status: 'unavailable',
          environment: {},
          message: 'Tylina tool runtime is unavailable.',
          retryable: false
        }
      }
      const { kind: _, ...runtime } = await appControl.toolRuntime({ retry })
      return {
        workspaceRoot: rootPath,
        skillsRoot: skillsRootPath,
        ...runtime
      }
    },

    async setMainFile({ file }) {
      if (!appControl) {
        throw new Error('Tylina app control is unavailable')
      }
      const candidateMainFilePath = resolveTylinaMcpWorkspaceRelativePath(
        rootPath,
        file
      )
      if (extname(candidateMainFilePath).toLocaleLowerCase() !== '.typ') {
        throw new Error('Tylina main file must be a .typ file')
      }
      const snapshot = await loadTylinaMcpWorkspaceSnapshot({
        rootPath,
        mainFilePath: candidateMainFilePath,
        sha256
      })
      if (!snapshot.workspace || !snapshot.mainFileRelativePath) {
        throw new Error('The requested main Typst file is not available')
      }
      const validation = await intelligence.validateWorkspace({
        workspace: snapshot.workspace
      })
      if (!validation.valid) {
        const firstDiagnostic = validation.diagnostics?.[0]?.message
        throw new Error(boundedText(
          firstDiagnostic || validation.error ||
            'The requested main Typst file does not compile',
          MAX_ERROR_LENGTH
        ))
      }
      const result = await appControl.setMainFile({
        mainFile: snapshot.mainFileRelativePath
      })
      selectedMainFilePath = resolveTylinaMcpWorkspaceRelativePath(
        rootPath,
        result.mainFile
      )
      return {
        valid: true,
        previousMainFile: result.previousMainFile,
        mainFile: result.mainFile
      }
    },

    async exportDocument(request) {
      if (!appControl) {
        throw new Error('Tylina app control is unavailable')
      }
      const currentMainFilePath = await readCurrentMainFilePath()
      if (!currentMainFilePath) {
        throw new Error('This workspace does not have a main Typst file.')
      }
      const mainFile = createTylinaMcpDisplayRelativePath(
        rootPath,
        currentMainFilePath
      )
      const result = await appControl.exportDocument({
        mainFile,
        ...request
      })
      return { format: result.format, mainFile, paths: result.paths }
    },

    async listTemplates(request) {
      if (appControl?.listTemplates) return appControl.listTemplates(request)
      if (!loadTemplateCatalog) {
        return {
          available: false,
          source: 'tylina-template-registry',
          sourceUrl: 'https://packages.typst.org/preview/index.json',
          error: 'Tylina template registry is unavailable'
        }
      }
      return listTylinaMcpTemplates({ loadCatalog: loadTemplateCatalog, request })
    },

    async inspectTemplate(request) {
      if (appControl?.inspectTemplate) return appControl.inspectTemplate(request)
      if (!inspectTemplate) {
        return {
          available: false,
          spec: request.spec,
          error: 'Tylina template inspection is unavailable'
        }
      }
      return inspectTylinaMcpTemplate({ inspectTemplate, request })
    },

    readSkillResource(request) {
      return loadSkillResource(request)
    },

    async validateDocument() {
      const snapshot = await loadCurrentSnapshot()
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
      const currentMainFilePath = await readCurrentMainFilePath()
      const snapshot = await loadTylinaMcpWorkspaceSnapshot({
        rootPath,
        mainFilePath: currentMainFilePath,
        sha256
      })
      if (
        !snapshot.workspace ||
        !snapshot.mainFileRelativePath ||
        !snapshot.mainFileSha256 ||
        !currentMainFilePath
      ) {
        return missingMainResult(snapshot.mainFileRelativePath)
      }
      try {
        const nodes = await intelligence.documentNodes({
          workspace: snapshot.workspace,
          filePath: currentMainFilePath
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
      const currentMainFilePath = await readCurrentMainFilePath()
      const mainFileRelativePath = currentMainFilePath
        ? createTylinaMcpDisplayRelativePath(rootPath, currentMainFilePath)
        : null
      try {
        const sourceFilePath = resolveTylinaMcpSourceFilePath({
          rootPath,
          mainFilePath: currentMainFilePath,
          file
        })
        const snapshot = await loadTylinaMcpWorkspaceSnapshot({
          rootPath,
          mainFilePath: currentMainFilePath,
          materializedSourceFilePath: sourceFilePath,
          sha256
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
          sourceFile: createTylinaMcpDisplayRelativePath(rootPath, sourceFilePath),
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
      const snapshot = await loadCurrentSnapshot()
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
      const snapshot = await loadCurrentSnapshot()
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
      const snapshot = await loadCurrentSnapshot()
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

function createMcpDiagnostics(
  rootPath: string,
  diagnostics: WorkspaceDiagnostic[]
): TylinaMcpDiagnostic[] {
  return diagnostics.slice(0, MAX_MCP_DIAGNOSTICS).map((diagnostic) => {
    const location = createMcpDiagnosticLocation(rootPath, diagnostic)
    return {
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
      ...(location ? { location } : {})
    }
  })
}

function createMcpDiagnosticLocation(
  rootPath: string,
  diagnostic: WorkspaceDiagnostic
): TylinaMcpDiagnostic['location'] | undefined {
  if (!diagnostic.range) return undefined
  let file: string
  try {
    file = createTylinaMcpDisplayRelativePath(
      rootPath,
      diagnostic.range.filePath
    )
  } catch {
    return undefined
  }
  return {
    file,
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
        file: createTylinaMcpDisplayRelativePath(rootPath, node.range.filePath),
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
        file: createTylinaMcpDisplayRelativePath(rootPath, node.range.filePath),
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
