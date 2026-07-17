import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

import type {
  BibliographyEntry,
  ContentPastePlan,
  DocumentContext,
  DocumentLinkTarget,
  DocumentTarget,
  DocumentTargetContext,
  DocumentIntelligenceProvider,
  IncrementalSvgFrame,
  LinkEditorInspection,
  MarkdownPastePlan,
  MermaidEditorInspection,
  PagePoint,
  PageSize,
  RenderedHit,
  SourceCommandPlan,
  SourceEditPlan,
  SourceRange,
  TableEditorInspection,
  WorkspaceState,
  WorkspaceValidation
} from '../index'
import type {
  MermaidEditorRangeRequest,
  LinkEditorRangeRequest,
  PrepareLinkEditRequest,
  PrepareDocumentSetupRequest,
  PrepareMathInsertionRequest,
  PrepareMermaidEditRequest,
  PrepareTableEditRequest,
  TableEditorRangeRequest
} from './visual-source-tool-requests'
export type {
  MermaidEditorRangeRequest,
  LinkEditorRangeRequest,
  PrepareLinkEditRequest,
  PrepareDocumentSetupRequest,
  PrepareMathInsertionRequest,
  PrepareMermaidEditRequest,
  PrepareTableEditRequest,
  TableEditorRangeRequest
} from './visual-source-tool-requests'
import {
  convertDocumentContextResponse,
  convertDocumentTargetResponse,
  convertSourceCommandPlanResponse,
  convertSourceRangeResponse,
  convertSourceRangesResponse,
  expectBibliographyEntries,
  expectContentPastePlan,
  expectDocumentLinkTarget,
  expectIncrementalSvgFrame,
  expectLinkEditorInspection,
  expectMarkdownPastePlan,
  expectMermaidEditorInspection,
  expectRenderedPositions,
  expectRenderedSelectionBoxes,
  expectRenderedSvgPages,
  expectTableEditorInspection,
  expectWorkspaceValidation,
  requireSourceRange
} from './sidecar-response'
import {
  createSidecarRequest,
  type PrepareContentPasteRequest,
  type PrepareMarkdownPasteRequest,
  type PrepareSourceCommandRequest,
  type PrepareSourceEditRequest,
  type SidecarQuery,
  type SidecarRequest,
  type SidecarServeRequest,
  type SidecarServeResponse,
  type SourceOffsetRequest,
  type SourceRangeRequest
} from './sidecar-request'
export type {
  PrepareContentPasteRequest,
  PrepareMarkdownPasteRequest,
  PrepareSourceCommandRequest,
  PrepareSourceEditRequest,
  SourceOffsetRequest,
  SourceRangeRequest
} from './sidecar-request'
import { convertSourceEditPlanResponse } from './source-edit-plan-response'

export interface RenderedPosition extends PagePoint {
  pageIndex: number
  height: number
  kind: 'text' | 'element'
}

export interface RenderedSelectionBox {
  pageIndex: number
  x: number
  y: number
  width: number
  height: number
}

export interface RenderedSvgPage {
  pageIndex: number
  pageSize: PageSize
  pageOffset?: PagePoint
  svg: string
}

export interface TinymistSidecarProviderOptions {
  command: string
  args?: string[]
  cwd?: string
  workspace: WorkspaceState
}

export interface TinymistSidecarClientOptions {
  command: string
  args?: string[]
  cwd?: string
}

export interface TinymistSidecarProvider extends DocumentIntelligenceProvider {
  compileToSvgPages(): Promise<RenderedSvgPage[]>
  bibliographyEntries(): Promise<BibliographyEntry[]>
  prepareSourceEdit(request: PrepareSourceEditRequest): Promise<SourceEditPlan>
  prepareSourceCommand(request: PrepareSourceCommandRequest): Promise<SourceCommandPlan | null>
  prepareMarkdownPaste(request: PrepareMarkdownPasteRequest): Promise<MarkdownPastePlan>
  prepareContentPaste(request: PrepareContentPasteRequest): Promise<ContentPastePlan>
  prepareMathInsertion(request: PrepareMathInsertionRequest): Promise<SourceEditPlan>
  inspectTable(request: TableEditorRangeRequest): Promise<TableEditorInspection>
  prepareTableEdit(request: PrepareTableEditRequest): Promise<SourceEditPlan>
  inspectMermaid(request: MermaidEditorRangeRequest): Promise<MermaidEditorInspection>
  prepareMermaidEdit(request: PrepareMermaidEditRequest): Promise<SourceEditPlan>
  prepareDocumentSetup(request: PrepareDocumentSetupRequest): Promise<SourceEditPlan>
  inspectLink(request: LinkEditorRangeRequest): Promise<LinkEditorInspection | null>
  prepareLinkEdit(request: PrepareLinkEditRequest): Promise<SourceEditPlan>
  documentLinkTargetForHit(hit: RenderedHit): Promise<DocumentLinkTarget | null>
  documentTargetForSourceOffset(request: SourceOffsetRequest): Promise<DocumentTarget | null>
  inspectDocumentContext(request: SourceRangeRequest): Promise<DocumentContext | null>
  documentPrefixRange(request: { filePath: string }): Promise<SourceRange>
  labelAttachTargetForSourceOffset(request: SourceOffsetRequest): Promise<DocumentTarget | null>
  renderedPositionsForSourceOffset(request: SourceOffsetRequest): Promise<RenderedPosition[]>
  renderedSelectionBoxesForSourceRange(
    request: SourceRangeRequest
  ): Promise<RenderedSelectionBox[]>
  selectionLadderForSourceRange(request: SourceRangeRequest): Promise<SourceRange[]>
}

export interface TinymistSidecarClient {
  validateWorkspace(request: { workspace: WorkspaceState }): Promise<WorkspaceValidation>
  compileToSvgPages(request: { workspace: WorkspaceState }): Promise<RenderedSvgPage[]>
  bibliographyEntries(request: { workspace: WorkspaceState }): Promise<BibliographyEntry[]>
  prepareSourceEdit(request: {
    workspace: WorkspaceState
  } & PrepareSourceEditRequest): Promise<SourceEditPlan>
  prepareSourceCommand(request: {
    workspace: WorkspaceState
  } & PrepareSourceCommandRequest): Promise<SourceCommandPlan | null>
  prepareMarkdownPaste(request: {
    workspace: WorkspaceState
  } & PrepareMarkdownPasteRequest): Promise<MarkdownPastePlan>
  prepareContentPaste(request: {
    workspace: WorkspaceState
  } & PrepareContentPasteRequest): Promise<ContentPastePlan>
  prepareMathInsertion(request: {
    workspace: WorkspaceState
  } & PrepareMathInsertionRequest): Promise<SourceEditPlan>
  inspectTable(request: {
    workspace: WorkspaceState
  } & TableEditorRangeRequest): Promise<TableEditorInspection>
  prepareTableEdit(request: {
    workspace: WorkspaceState
  } & PrepareTableEditRequest): Promise<SourceEditPlan>
  inspectMermaid(request: {
    workspace: WorkspaceState
  } & MermaidEditorRangeRequest): Promise<MermaidEditorInspection>
  prepareMermaidEdit(request: {
    workspace: WorkspaceState
  } & PrepareMermaidEditRequest): Promise<SourceEditPlan>
  prepareDocumentSetup(request: {
    workspace: WorkspaceState
  } & PrepareDocumentSetupRequest): Promise<SourceEditPlan>
  inspectLink(request: {
    workspace: WorkspaceState
  } & LinkEditorRangeRequest): Promise<LinkEditorInspection | null>
  prepareLinkEdit(request: {
    workspace: WorkspaceState
  } & PrepareLinkEditRequest): Promise<SourceEditPlan>
  compileToIncrementalSvgFrame(request: {
    workspace: WorkspaceState
    full: boolean
  }): Promise<IncrementalSvgFrame>
  resolveSourceRangeForHit(request: {
    workspace: WorkspaceState
    hit: RenderedHit
    mode?: 'exact' | 'nearest'
    allowedFilePaths?: string[]
  }): Promise<SourceRange | null>
  documentLinkTargetForHit(request: {
    workspace: WorkspaceState
    hit: RenderedHit
  }): Promise<DocumentLinkTarget | null>
  renderedPositionsForSourceOffset(request: {
    workspace: WorkspaceState
    filePath: string
    offset: number
  }): Promise<RenderedPosition[]>
  documentTargetForSourceOffset(request: {
    workspace: WorkspaceState
    filePath: string
    offset: number
    context?: DocumentTargetContext
  }): Promise<DocumentTarget | null>
  inspectDocumentContext(request: {
    workspace: WorkspaceState
  } & SourceRangeRequest): Promise<DocumentContext | null>
  documentPrefixRange(request: {
    workspace: WorkspaceState
    filePath: string
  }): Promise<SourceRange>
  labelAttachTargetForSourceOffset(request: {
    workspace: WorkspaceState
    filePath: string
    offset: number
  }): Promise<DocumentTarget | null>
  renderedSelectionBoxesForSourceRange(request: {
    workspace: WorkspaceState
    filePath: string
    startOffset: number
    endOffset: number
  }): Promise<RenderedSelectionBox[]>
  selectionLadderForSourceRange(request: {
    workspace: WorkspaceState
    filePath: string
    startOffset: number
    endOffset: number
  }): Promise<SourceRange[]>
  dispose(): void
}

export function createTinymistSidecarProvider(
  options: TinymistSidecarProviderOptions
): TinymistSidecarProvider {
  const args = options.args ?? []

  async function runQuery(query: SidecarQuery): Promise<unknown> {
    return runSidecarProcess({
      command: options.command,
      args,
      cwd: options.cwd,
      request: createSidecarRequest(options.workspace, query)
    })
  }

  return {
    async compileToSvgPages() {
      const response = await runQuery({
        kind: 'compileToSvgPages'
      })

      return expectRenderedSvgPages(response)
    },

    async bibliographyEntries() {
      const response = await runQuery({ kind: 'bibliographyEntries' })
      return expectBibliographyEntries(response)
    },

    async prepareSourceEdit(request) {
      const response = await runQuery({
        kind: 'prepareSourceEdit',
        ...request
      })

      return convertSourceEditPlanResponse(
        options.workspace,
        request.filePath,
        response
      )
    },

    async prepareSourceCommand(request) {
      const response = await runQuery({
        kind: 'prepareSourceCommand',
        ...request
      })
      return convertSourceCommandPlanResponse(request.source, response)
    },

    async prepareMarkdownPaste(request) {
      const response = await runQuery({
        kind: 'prepareMarkdownPaste',
        ...request
      })
      return expectMarkdownPastePlan(response)
    },

    async prepareContentPaste(request) {
      const response = await runQuery({
        kind: 'prepareContentPaste',
        ...request
      })
      return expectContentPastePlan(response)
    },

    async prepareMathInsertion(request) {
      const response = await runQuery({
        kind: 'prepareMathInsertion',
        ...request
      })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async inspectTable(request) {
      const response = await runQuery({ kind: 'inspectTable', ...request })
      return expectTableEditorInspection(options.workspace, response)
    },

    async prepareTableEdit(request) {
      const response = await runQuery({ kind: 'prepareTableEdit', ...request })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async inspectMermaid(request) {
      const response = await runQuery({ kind: 'inspectMermaid', ...request })
      return expectMermaidEditorInspection(options.workspace, response)
    },

    async prepareMermaidEdit(request) {
      const response = await runQuery({ kind: 'prepareMermaidEdit', ...request })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async prepareDocumentSetup(request) {
      const response = await runQuery({ kind: 'prepareDocumentSetup', ...request })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async inspectLink(request) {
      const response = await runQuery({ kind: 'inspectLink', ...request })
      return expectLinkEditorInspection(options.workspace, response)
    },

    async prepareLinkEdit(request) {
      const response = await runQuery({ kind: 'prepareLinkEdit', ...request })
      return convertSourceEditPlanResponse(options.workspace, request.filePath, response)
    },

    async resolveSourceRangeForHit(hit, mode, allowedFilePaths) {
      const response = await runQuery({
        kind: 'resolveSourceRangeForHit',
        hit,
        mode,
        ...(allowedFilePaths ? { allowedFilePaths: [...allowedFilePaths] } : {})
      })

      return convertSourceRangeResponse(options.workspace, response)
    },

    async documentLinkTargetForHit(hit) {
      const response = await runQuery({ kind: 'documentLinkTargetForHit', hit })
      return expectDocumentLinkTarget(response)
    },

    async renderedPositionsForSourceOffset(request) {
      const response = await runQuery({
        kind: 'sourceOffsetToRenderedPositions',
        filePath: request.filePath,
        offset: request.offset
      })

      return expectRenderedPositions(response)
    },

    async documentTargetForSourceOffset(request) {
      const response = await runQuery({
        kind: 'documentTargetForSourceOffset',
        filePath: request.filePath,
        offset: request.offset,
        context: request.context
      })

      return convertDocumentTargetResponse(options.workspace, response)
    },

    async inspectDocumentContext(request) {
      const response = await runQuery({ kind: 'inspectDocumentContext', ...request })
      return convertDocumentContextResponse(options.workspace, response)
    },

    async documentPrefixRange(request) {
      const response = await runQuery({
        kind: 'documentPrefixRange',
        filePath: request.filePath
      })

      return requireSourceRange(options.workspace, response)
    },

    async labelAttachTargetForSourceOffset(request) {
      const response = await runQuery({
        kind: 'labelAttachTargetForSourceOffset',
        filePath: request.filePath,
        offset: request.offset
      })

      return convertDocumentTargetResponse(options.workspace, response)
    },

    async renderedSelectionBoxesForSourceRange(request) {
      const response = await runQuery({
        kind: 'sourceRangeToRenderedSelectionBoxes',
        filePath: request.filePath,
        startOffset: request.startOffset,
        endOffset: request.endOffset
      })

      return expectRenderedSelectionBoxes(response)
    },

    async selectionLadderForSourceRange(request) {
      const response = await runQuery({
        kind: 'selectionLadderForSourceRange',
        filePath: request.filePath,
        startOffset: request.startOffset,
        endOffset: request.endOffset
      })

      return convertSourceRangesResponse(options.workspace, response)
    }
  }
}

export function createTinymistSidecarClient(
  options: TinymistSidecarClientOptions
): TinymistSidecarClient {
  let nextRequestId = 1
  const pending = new Map<
    number,
    {
      resolve: (response: unknown) => void
      reject: (error: Error) => void
    }
  >()
  let stderr = ''
  let closed = false
  const child = spawn(options.command, options.args ?? [], {
    cwd: options.cwd,
    stdio: ['pipe', 'pipe', 'pipe']
  })
  const stdout = createInterface({ input: child.stdout })

  const rejectAll = (error: Error): void => {
    for (const { reject } of pending.values()) {
      reject(error)
    }
    pending.clear()
  }

  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk
  })
  child.on('error', rejectAll)
  child.on('close', (code: number | null, signal: string | null) => {
    closed = true
    stdout.close()
    if (pending.size > 0) {
      rejectAll(
        new Error(
          `Tinymist sidecar exited with ${formatExitStatus(code, signal)}\n${stderr.trim()}`
        )
      )
    }
  })
  stdout.on('line', (line) => {
    let response: SidecarServeResponse
    try {
      response = JSON.parse(line) as SidecarServeResponse
    } catch (error) {
      rejectAll(new Error(`Tinymist sidecar returned invalid JSON: ${String(error)}`))
      return
    }

    const request = pending.get(response.id)
    if (!request) {
      return
    }
    pending.delete(response.id)

    if (response.error) {
      request.reject(new Error(response.error))
      return
    }

    request.resolve(response.result)
  })

  function runQuery(workspace: WorkspaceState, query: SidecarQuery): Promise<unknown> {
    if (closed || child.stdin.destroyed) {
      return Promise.reject(new Error('Tinymist sidecar is not running'))
    }

    const id = nextRequestId++
    const request: SidecarServeRequest = {
      id,
      ...createSidecarRequest(workspace, query)
    }

    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      child.stdin.write(`${JSON.stringify(request)}\n`, (error) => {
        if (error) {
          pending.delete(id)
          reject(error)
        }
      })
    })
  }

  return {
    async validateWorkspace({ workspace }) {
      const response = await runQuery(workspace, { kind: 'validateWorkspace' })
      return expectWorkspaceValidation(response)
    },

    async compileToSvgPages({ workspace }) {
      const response = await runQuery(workspace, {
        kind: 'compileToSvgPages'
      })

      return expectRenderedSvgPages(response)
    },

    async bibliographyEntries({ workspace }) {
      const response = await runQuery(workspace, { kind: 'bibliographyEntries' })
      return expectBibliographyEntries(response)
    },

    async prepareSourceEdit({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareSourceEdit',
        ...request
      })

      return convertSourceEditPlanResponse(
        workspace,
        request.filePath,
        response
      )
    },

    async prepareSourceCommand({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareSourceCommand',
        ...request
      })
      return convertSourceCommandPlanResponse(request.source, response)
    },

    async prepareMarkdownPaste({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareMarkdownPaste',
        ...request
      })
      return expectMarkdownPastePlan(response)
    },

    async prepareContentPaste({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareContentPaste',
        ...request
      })
      return expectContentPastePlan(response)
    },

    async prepareMathInsertion({ workspace, ...request }) {
      const response = await runQuery(workspace, {
        kind: 'prepareMathInsertion',
        ...request
      })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async inspectTable({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'inspectTable', ...request })
      return expectTableEditorInspection(workspace, response)
    },

    async prepareTableEdit({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'prepareTableEdit', ...request })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async inspectMermaid({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'inspectMermaid', ...request })
      return expectMermaidEditorInspection(workspace, response)
    },

    async prepareMermaidEdit({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'prepareMermaidEdit', ...request })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async prepareDocumentSetup({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'prepareDocumentSetup', ...request })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async inspectLink({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'inspectLink', ...request })
      return expectLinkEditorInspection(workspace, response)
    },

    async prepareLinkEdit({ workspace, ...request }) {
      const response = await runQuery(workspace, { kind: 'prepareLinkEdit', ...request })
      return convertSourceEditPlanResponse(workspace, request.filePath, response)
    },

    async compileToIncrementalSvgFrame({ workspace, full }) {
      const response = await runQuery(workspace, {
        kind: 'compileToIncrementalSvgFrame',
        full
      })

      return expectIncrementalSvgFrame(response)
    },

    async resolveSourceRangeForHit({ workspace, hit, mode, allowedFilePaths }) {
      const response = await runQuery(workspace, {
        kind: 'resolveSourceRangeForHit',
        hit,
        mode,
        ...(allowedFilePaths ? { allowedFilePaths } : {})
      })

      return convertSourceRangeResponse(workspace, response)
    },

    async documentLinkTargetForHit({ workspace, hit }) {
      const response = await runQuery(workspace, { kind: 'documentLinkTargetForHit', hit })
      return expectDocumentLinkTarget(response)
    },

    async renderedPositionsForSourceOffset({ workspace, filePath, offset }) {
      const response = await runQuery(workspace, {
        kind: 'sourceOffsetToRenderedPositions',
        filePath,
        offset
      })

      return expectRenderedPositions(response)
    },

    async documentTargetForSourceOffset({ workspace, filePath, offset, context }) {
      const response = await runQuery(workspace, {
        kind: 'documentTargetForSourceOffset',
        filePath,
        offset,
        context
      })

      return convertDocumentTargetResponse(workspace, response)
    },

    async inspectDocumentContext({ workspace, filePath, startOffset, endOffset }) {
      const response = await runQuery(workspace, {
        kind: 'inspectDocumentContext',
        filePath,
        startOffset,
        endOffset
      })
      return convertDocumentContextResponse(workspace, response)
    },

    async documentPrefixRange({ workspace, filePath }) {
      const response = await runQuery(workspace, {
        kind: 'documentPrefixRange',
        filePath
      })

      return requireSourceRange(workspace, response)
    },

    async labelAttachTargetForSourceOffset({ workspace, filePath, offset }) {
      const response = await runQuery(workspace, {
        kind: 'labelAttachTargetForSourceOffset',
        filePath,
        offset
      })

      return convertDocumentTargetResponse(workspace, response)
    },

    async renderedSelectionBoxesForSourceRange({
      workspace,
      filePath,
      startOffset,
      endOffset
    }) {
      const response = await runQuery(workspace, {
        kind: 'sourceRangeToRenderedSelectionBoxes',
        filePath,
        startOffset,
        endOffset
      })

      return expectRenderedSelectionBoxes(response)
    },

    async selectionLadderForSourceRange({
      workspace,
      filePath,
      startOffset,
      endOffset
    }) {
      const response = await runQuery(workspace, {
        kind: 'selectionLadderForSourceRange',
        filePath,
        startOffset,
        endOffset
      })

      return convertSourceRangesResponse(workspace, response)
    },

    dispose() {
      closed = true
      child.stdin.end()
      child.kill()
      stdout.close()
      rejectAll(new Error('Tinymist sidecar disposed'))
    }
  }
}

function runSidecarProcess({
  command,
  args,
  cwd,
  request
}: {
  command: string
  args: string[]
  cwd?: string
  request: SidecarRequest
}): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    let settled = false

    const fail = (error: Error): void => {
      if (settled) {
        return
      }
      settled = true
      reject(error)
    }

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.on('error', fail)
    child.on('close', (code: number | null, signal: string | null) => {
      if (settled) {
        return
      }

      if (code !== 0) {
        fail(
          new Error(
            `Tinymist sidecar exited with ${formatExitStatus(code, signal)}\n${stderr.trim()}`
          )
        )
        return
      }

      try {
        const parsed = JSON.parse(stdout)
        settled = true
        resolve(parsed)
      } catch (error) {
        fail(new Error(`Tinymist sidecar returned invalid JSON: ${String(error)}`))
      }
    })
    child.stdin.on('error', fail)
    child.stdin.end(JSON.stringify(request))
  })
}

function formatExitStatus(code: number | null, signal: string | null): string {
  if (code !== null) {
    return `code ${code}`
  }

  return `signal ${signal ?? 'unknown'}`
}
