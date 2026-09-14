import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'
import { DOCUMENT_NODE_KINDS, type DocumentNode, type DocumentNodeKind, type WorkspaceDiagnostic } from '@tylina/document-intelligence'
import { createWorkspacePathExtension } from '@tylina/editor-host/workspace-path'
import { createTylinaMcpTemplateToolMethods } from './template-tools'
import { createTylinaMcpPackageToolMethods } from './package-tools'
import { createTylinaMcpDocumentImportTool } from './document-import-tools'
import { createTylinaMcpOpenImageToolMethods } from './open-image-tools'
import { createTylinaMcpDisplayRelativePath, resolveTylinaMcpSourceFilePath, resolveTylinaMcpWorkspaceRelativePath } from './workspace-paths'
import { decodeImageBase64 } from './image-bytes'
import type { TylinaMcpToolServiceOptions, TylinaMcpSnapshotRequest } from './ports'
import type { TylinaMcpToolService, TylinaMcpDiagnostic, TylinaMcpOutlineHeading, TylinaMcpSemanticTarget, TylinaMcpRenderPageFailure } from './contracts'
export type * from './contracts'
import {
  DEFAULT_MCP_OVERVIEW_PAGE_COUNT,
  DEFAULT_MCP_OVERVIEW_PPI,
  DEFAULT_MCP_PAGE_PPI,
  MAX_MCP_OVERVIEW_PAGE_COUNT,
  MAX_MCP_OVERVIEW_PPI,
  MAX_MCP_PAGE_PPI,
  MIN_MCP_OVERVIEW_PPI,
  MIN_MCP_PAGE_PPI
} from './tool-constants'
export * from './tool-constants'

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
export function createTylinaMcpToolService({
  rootPath, mainFilePath, intelligence, loadTemplateCatalog, loadPackageCatalog,
  inspectTemplate, readSkillResource,
  appControl, skillsRootPath = null, bundledSlideThemesRoot = null, loadSnapshot: loadWorkspaceSnapshot, sha256,
  pdfOcrRuntimeAssets, sourceDocumentIngestion, openImageRequest, dispose
}: TylinaMcpToolServiceOptions): TylinaMcpToolService {
  const loadSkillResource = readSkillResource ?? (async ({ path }) => ({
    available: false as const,
    path,
    error: 'Packaged Skill resources are unavailable'
  }))
  const templateTools = createTylinaMcpTemplateToolMethods({
    appControl,
    loadTemplateCatalog,
    inspectTemplate
  })
  const packageTools = createTylinaMcpPackageToolMethods({
    loadPackageCatalog,
    readSkillResource: loadSkillResource
  })
  const loadSnapshot = async (request: TylinaMcpSnapshotRequest) => {
    request.signal?.throwIfAborted()
    const snapshot = await loadWorkspaceSnapshot(request)
    request.signal?.throwIfAborted()
    return snapshot
  }
  let selectedMainFilePath = mainFilePath
  const readCurrentMainFilePath = async (signal?: AbortSignal): Promise<string | null> => {
    signal?.throwIfAborted()
    if (!appControl) return selectedMainFilePath
    const current = await appControl.getCurrentMainFile(signal)
    signal?.throwIfAborted()
    selectedMainFilePath = current.mainFile
      ? resolveTylinaMcpWorkspaceRelativePath(rootPath, current.mainFile)
      : null
    return selectedMainFilePath
  }
  const loadCurrentSnapshot = async (signal?: AbortSignal) => loadSnapshot({
    rootPath,
    mainFilePath: await readCurrentMainFilePath(signal), signal
  })
  const fileCommand = appControl?.fileCommand?.bind(appControl)
  const openImageTools = createTylinaMcpOpenImageToolMethods({
    request: openImageRequest,
    sha256,
    fileCommand
  })
  const importDocument = createTylinaMcpDocumentImportTool({
    rootPath,
    loadSnapshot,
    sha256,
    fileCommand,
    pdfOcrRuntimeAssets,
    ingest: sourceDocumentIngestion
  })
  return {
    ...templateTools,
    ...packageTools,
    ...openImageTools,
    ...(fileCommand ? { fileCommand } : {}),
    async presenterControl(command, signal) {
      if (!appControl?.presenterControl) throw new Error('Presenter is unavailable in this host')
      return (await appControl.presenterControl(command, signal)).state
    },
    async viewState(signal) {
      if (!appControl?.getViewState) throw new Error('View control is unavailable in this host')
      return (await appControl.getViewState(signal)).state
    },
    async setView(change, signal) {
      if (!appControl?.setView) throw new Error('View control is unavailable in this host')
      return (await appControl.setView(change, signal)).state
    },
    async editorContext(signal) {
      if (!appControl?.getEditorContext) throw new Error('Live editor context is unavailable in this host')
      signal?.throwIfAborted()
      const result = await appControl.getEditorContext(signal)
      signal?.throwIfAborted()
      return result.context
    },
    async workspaceInfo(signal) {
      const snapshot = await loadCurrentSnapshot(signal)
      return {
        root: rootPath,
        mainFile: snapshot.mainFileRelativePath,
        mainFileAvailable: snapshot.workspace !== null,
        sourceFileCount: snapshot.sourceFileCount,
        resourceFileCount: snapshot.resourceFileCount,
        fileCountsScope: 'known',
        skillsRoot: skillsRootPath,
        bundledSlideThemesRoot
      }
    },

    async toolRuntime({ retry = false } = {}, signal) {
      signal?.throwIfAborted()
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
      const { kind: _, ...runtime } = await appControl.toolRuntime({ retry }, signal)
      signal?.throwIfAborted()
      return {
        workspaceRoot: rootPath,
        skillsRoot: skillsRootPath,
        ...runtime
      }
    },

    async setMainFile({ file }, signal) {
      signal?.throwIfAborted()
      if (!appControl) {
        throw new Error('Tylina app control is unavailable')
      }
      const candidateMainFilePath = resolveTylinaMcpWorkspaceRelativePath(
        rootPath,
        file
      )
      if (createWorkspacePathExtension(candidateMainFilePath).toLocaleLowerCase() !== '.typ') {
        throw new Error('Tylina main file must be a .typ file')
      }
      const snapshot = await loadSnapshot({
        rootPath,
        mainFilePath: candidateMainFilePath, signal
      })
      signal?.throwIfAborted()
      if (!snapshot.workspace || !snapshot.mainFileRelativePath) {
        throw new Error('The requested main Typst file is not available')
      }
      const validation = await intelligence.validateWorkspace({
        workspace: snapshot.workspace
      }, signal)
      signal?.throwIfAborted()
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
      }, signal)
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

    async exportDocument(request, signal) {
      signal?.throwIfAborted()
      if (!appControl) {
        throw new Error('Tylina app control is unavailable')
      }
      const currentMainFilePath = await readCurrentMainFilePath(signal)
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
      }, signal)
      return { format: result.format, mainFile, paths: result.paths }
    },

    importDocument,

    readSkillResource(request) {
      return loadSkillResource(request)
    },

    async validateDocument(signal) {
      const snapshot = await loadCurrentSnapshot(signal)
      if (!snapshot.workspace) {
        return missingMainResult(snapshot.mainFileRelativePath)
      }
      try {
        const validation = await intelligence.validateWorkspace({
          workspace: snapshot.workspace
        }, signal)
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
        if (error instanceof EngineOperationCancelled) throw error
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      } finally { signal?.throwIfAborted() }
    },

    async evaluateDocument({ expression }, signal) {
      const snapshot = await loadCurrentSnapshot(signal)
      if (
        !snapshot.workspace ||
        !snapshot.mainFileRelativePath ||
        !snapshot.mainFileSha256
      ) {
        return missingMainResult(snapshot.mainFileRelativePath)
      }
      try {
        const evaluation = await intelligence.evaluateExpression({
          workspace: snapshot.workspace,
          expression
        }, signal)
        return {
          valid: true,
          mainFile: snapshot.mainFileRelativePath,
          mainFileSha256: snapshot.mainFileSha256,
          value: evaluation.value,
          ...(evaluation.warnings?.length
            ? { warnings: evaluation.warnings }
            : {})
        }
      } catch (error) {
        if (error instanceof EngineOperationCancelled) throw error
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      } finally { signal?.throwIfAborted() }
    },

    async documentOutline(signal) {
      const currentMainFilePath = await readCurrentMainFilePath(signal)
      const snapshot = await loadSnapshot({
        rootPath,
        mainFilePath: currentMainFilePath, signal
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
        }, signal)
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
        if (error instanceof EngineOperationCancelled) throw error
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      } finally { signal?.throwIfAborted() }
    },

    async semanticTargets({ file, kinds }, signal) {
      const currentMainFilePath = await readCurrentMainFilePath(signal)
      const mainFileRelativePath = currentMainFilePath
        ? createTylinaMcpDisplayRelativePath(rootPath, currentMainFilePath)
        : null
      try {
        const sourceFilePath = resolveTylinaMcpSourceFilePath({
          rootPath,
          mainFilePath: currentMainFilePath,
          file
        })
        const snapshot = await loadSnapshot({
          rootPath,
          mainFilePath: currentMainFilePath,
          materializedSourceFilePath: sourceFilePath, signal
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
        }, signal)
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
          sourceFileSha256: await sha256(source),
          scope: 'source-file',
          targetCount,
          targets,
          ...(targetCount > targets.length
            ? { targetsTruncated: true }
            : {})
        }
      } catch (error) {
        if (error instanceof EngineOperationCancelled) throw error
        return {
          valid: false,
          mainFile: mainFileRelativePath,
          error: formatToolError(error)
        }
      } finally { signal?.throwIfAborted() }
    },

    async renderSummary(signal) {
      const snapshot = await loadCurrentSnapshot(signal)
      if (!snapshot.workspace) {
        return missingMainResult(snapshot.mainFileRelativePath)
      }
      try {
        const summary = await intelligence.renderPageSummary({
          workspace: snapshot.workspace
        }, signal)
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
        if (error instanceof EngineOperationCancelled) throw error
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      } finally { signal?.throwIfAborted() }
    },

    async renderOverview({ startPage, pageCount, ppi }, signal) {
      requireOverviewRequest({ startPage, pageCount, ppi })
      const snapshot = await loadCurrentSnapshot(signal)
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
        }, signal)
        const pages = await Promise.all(overview.pages.map(async (page) => {
          const pngBytes = decodeImageBase64(page.pngBase64)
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
            imageSha256: await sha256(pngBytes),
            pngBase64: page.pngBase64
          }
        }))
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
        if (error instanceof EngineOperationCancelled) throw error
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      } finally { signal?.throwIfAborted() }
    },

    async renderPage({ page, ppi }, signal) {
      requirePageRequest({ page, ppi })
      const snapshot = await loadCurrentSnapshot(signal)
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
        }, signal)
        const pngBytes = decodeImageBase64(rendered.pngBase64)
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
          imageSha256: await sha256(pngBytes),
          pngBase64: rendered.pngBase64
        }
      } catch (error) {
        if (error instanceof EngineOperationCancelled) throw error
        return {
          valid: false,
          mainFile: snapshot.mainFileRelativePath,
          error: formatToolError(error)
        }
      } finally { signal?.throwIfAborted() }
    },

    dispose() {
      dispose?.()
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
