import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

import type {
  BibliographyEntry,
  DocumentTarget,
  DocumentTargetContext,
  DocumentIntelligenceProvider,
  IncrementalSvgFrame,
  MarkdownPastePlan,
  PagePoint,
  PageSize,
  RenderedHit,
  SourceCommandKind,
  SourceCommandPlan,
  SourceEditPlan,
  SourceRange,
  WorkspaceState
} from '../index'
import { convertSourceEditPlanResponse } from './source-edit-plan-response'
import {
  countLineBreaks,
  sourceContentsForPath,
  utf16OffsetToUtf8Offset,
  utf8OffsetToUtf16Offset
} from './source-offset'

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

export interface SourceOffsetRequest {
  filePath: string
  offset: number
  context?: DocumentTargetContext
}

export interface SourceRangeRequest {
  filePath: string
  startOffset: number
  endOffset: number
}

export interface PrepareSourceEditRequest {
  filePath: string
  startOffset: number
  endOffset: number
  replacement: string
}

export interface PrepareSourceCommandRequest {
  source: string
  startOffset: number
  endOffset: number
  command: SourceCommandKind
}

export interface PrepareMarkdownPasteRequest {
  filePath: string
  startOffset: number
  endOffset: number
  markdown: string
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
  documentTargetForSourceOffset(request: SourceOffsetRequest): Promise<DocumentTarget | null>
  documentPrefixRange(request: { filePath: string }): Promise<SourceRange>
  labelAttachTargetForSourceOffset(request: SourceOffsetRequest): Promise<DocumentTarget | null>
  renderedPositionsForSourceOffset(request: SourceOffsetRequest): Promise<RenderedPosition[]>
  renderedSelectionBoxesForSourceRange(
    request: SourceRangeRequest
  ): Promise<RenderedSelectionBox[]>
  selectionLadderForSourceRange(request: SourceRangeRequest): Promise<SourceRange[]>
}

export interface TinymistSidecarClient {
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
  compileToIncrementalSvgFrame(request: {
    workspace: WorkspaceState
    full: boolean
  }): Promise<IncrementalSvgFrame>
  resolveSourceRangeForHit(request: {
    workspace: WorkspaceState
    hit: RenderedHit
  }): Promise<SourceRange | null>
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

type SidecarQuery =
  | {
      kind: 'compileToSvgPages'
    }
  | {
      kind: 'bibliographyEntries'
    }
  | {
      kind: 'compileToIncrementalSvgFrame'
      full: boolean
    }
  | ({ kind: 'prepareSourceEdit' } & PrepareSourceEditRequest)
  | ({ kind: 'prepareSourceCommand' } & PrepareSourceCommandRequest)
  | ({ kind: 'prepareMarkdownPaste' } & PrepareMarkdownPasteRequest)
  | {
      kind: 'sourceOffsetToRenderedPositions'
      filePath: string
      offset: number
    }
  | {
      kind: 'documentTargetForSourceOffset'
      filePath: string
      offset: number
      context?: DocumentTargetContext
    }
  | {
      kind: 'documentPrefixRange'
      filePath: string
    }
  | {
      kind: 'labelAttachTargetForSourceOffset'
      filePath: string
      offset: number
    }
  | {
      kind: 'sourceRangeToRenderedSelectionBoxes'
      filePath: string
      startOffset: number
      endOffset: number
    }
  | {
      kind: 'selectionLadderForSourceRange'
      filePath: string
      startOffset: number
      endOffset: number
    }
  | {
      kind: 'resolveSourceRangeForHit'
      hit: RenderedHit
    }

interface SidecarRequest {
  workspace: {
    rootPath: string
    mainFilePath: string
    sourceRevision: number
    files: Array<{
      path: string
      contents: string
    }>
    resources: Array<{
      path: string
      contentsBase64: string
    }>
  }
  query: SidecarQuery
}

interface SidecarServeRequest extends SidecarRequest {
  id: number
}

interface RenderedPositionsResponse {
  positions: RenderedPosition[]
}

interface RenderedSelectionBoxesResponse {
  boxes: RenderedSelectionBox[]
}

interface SourceRangeResponse {
  range: SourceRange | null
}

interface DocumentTargetResponse {
  target: DocumentTarget | null
}

interface SourceRangesResponse {
  ranges: SourceRange[]
}

interface RenderedSvgPagesResponse {
  pages: RenderedSvgPage[]
}

interface BibliographyEntriesResponse {
  bibliographyEntries: BibliographyEntry[]
}

interface IncrementalSvgFrameResponse {
  incrementalSvgFrame: IncrementalSvgFrame
}

interface SourceCommandPlanResponse {
  sourceCommandPlan: {
    edits: Array<{
      startOffset: number
      endOffset: number
      replacement: string
    }>
    selectionStartOffset: number
    selectionEndOffset: number
  } | null
}

interface MarkdownPastePlanResponse {
  markdownPastePlan: MarkdownPastePlan
}

interface SidecarServeResponse {
  id: number
  result?: unknown
  error?: string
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

      return expectRenderedSvgPagesResponse(response).pages
    },

    async bibliographyEntries() {
      const response = await runQuery({ kind: 'bibliographyEntries' })
      return expectBibliographyEntriesResponse(response).bibliographyEntries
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
      return expectMarkdownPastePlanResponse(response).markdownPastePlan
    },

    async resolveSourceRangeForHit(hit) {
      const response = await runQuery({
        kind: 'resolveSourceRangeForHit',
        hit
      })

      return convertSourceRangeResponse(options.workspace, response).range
    },

    async renderedPositionsForSourceOffset(request) {
      const response = await runQuery({
        kind: 'sourceOffsetToRenderedPositions',
        filePath: request.filePath,
        offset: request.offset
      })

      return expectRenderedPositionsResponse(response).positions
    },

    async documentTargetForSourceOffset(request) {
      const response = await runQuery({
        kind: 'documentTargetForSourceOffset',
        filePath: request.filePath,
        offset: request.offset,
        context: request.context
      })

      return convertDocumentTargetResponse(options.workspace, response).target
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

      return convertDocumentTargetResponse(options.workspace, response).target
    },

    async renderedSelectionBoxesForSourceRange(request) {
      const response = await runQuery({
        kind: 'sourceRangeToRenderedSelectionBoxes',
        filePath: request.filePath,
        startOffset: request.startOffset,
        endOffset: request.endOffset
      })

      return expectRenderedSelectionBoxesResponse(response).boxes
    },

    async selectionLadderForSourceRange(request) {
      const response = await runQuery({
        kind: 'selectionLadderForSourceRange',
        filePath: request.filePath,
        startOffset: request.startOffset,
        endOffset: request.endOffset
      })

      return convertSourceRangesResponse(options.workspace, response).ranges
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
    async compileToSvgPages({ workspace }) {
      const response = await runQuery(workspace, {
        kind: 'compileToSvgPages'
      })

      return expectRenderedSvgPagesResponse(response).pages
    },

    async bibliographyEntries({ workspace }) {
      const response = await runQuery(workspace, { kind: 'bibliographyEntries' })
      return expectBibliographyEntriesResponse(response).bibliographyEntries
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
      return expectMarkdownPastePlanResponse(response).markdownPastePlan
    },

    async compileToIncrementalSvgFrame({ workspace, full }) {
      const response = await runQuery(workspace, {
        kind: 'compileToIncrementalSvgFrame',
        full
      })

      return expectIncrementalSvgFrameResponse(response).incrementalSvgFrame
    },

    async resolveSourceRangeForHit({ workspace, hit }) {
      const response = await runQuery(workspace, {
        kind: 'resolveSourceRangeForHit',
        hit
      })

      return convertSourceRangeResponse(workspace, response).range
    },

    async renderedPositionsForSourceOffset({ workspace, filePath, offset }) {
      const response = await runQuery(workspace, {
        kind: 'sourceOffsetToRenderedPositions',
        filePath,
        offset
      })

      return expectRenderedPositionsResponse(response).positions
    },

    async documentTargetForSourceOffset({ workspace, filePath, offset, context }) {
      const response = await runQuery(workspace, {
        kind: 'documentTargetForSourceOffset',
        filePath,
        offset,
        context
      })

      return convertDocumentTargetResponse(workspace, response).target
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

      return convertDocumentTargetResponse(workspace, response).target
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

      return expectRenderedSelectionBoxesResponse(response).boxes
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

      return convertSourceRangesResponse(workspace, response).ranges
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

function createSidecarRequest(workspace: WorkspaceState, query: SidecarQuery): SidecarRequest {
  const textResources = Object.values(workspace.files)
    .filter((file) => !file.path.endsWith('.typ'))
    .map((file) => ({
      path: file.path,
      contentsBase64: Buffer.from(file.contents, 'utf8').toString('base64')
    }))
  return {
    workspace: {
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath,
      sourceRevision: workspace.sourceRevision,
      files: Object.values(workspace.files)
        .filter((file) => file.path.endsWith('.typ'))
        .map((file) => ({
          path: file.path,
          contents: file.contents
        }))
        .sort((left, right) => left.path.localeCompare(right.path)),
      resources: [
        ...Object.values(workspace.resources)
          .filter((resource) => typeof resource.contentsBase64 === 'string')
          .map((resource) => ({
            path: resource.path,
            contentsBase64: resource.contentsBase64 as string
          })),
        ...textResources
      ]
        .sort((left, right) => left.path.localeCompare(right.path))
    },
    query: createRustSidecarQuery(workspace, query)
  }
}

function createRustSidecarQuery(workspace: WorkspaceState, query: SidecarQuery): SidecarQuery {
  switch (query.kind) {
    case 'prepareSourceCommand':
      return {
        ...query,
        startOffset: utf16OffsetToUtf8Offset(query.source, query.startOffset),
        endOffset: utf16OffsetToUtf8Offset(query.source, query.endOffset)
      }
    case 'prepareSourceEdit': {
      const source = sourceContentsForPath(workspace, query.filePath)
      return {
        ...query,
        startOffset: utf16OffsetToUtf8Offset(source, query.startOffset),
        endOffset: utf16OffsetToUtf8Offset(source, query.endOffset)
      }
    }
    case 'prepareMarkdownPaste': {
      const source = sourceContentsForPath(workspace, query.filePath)
      return {
        ...query,
        startOffset: utf16OffsetToUtf8Offset(source, query.startOffset),
        endOffset: utf16OffsetToUtf8Offset(source, query.endOffset)
      }
    }
    case 'sourceOffsetToRenderedPositions': {
      const source = sourceContentsForPath(workspace, query.filePath)
      return {
        ...query,
        offset: utf16OffsetToUtf8Offset(source, query.offset)
      }
    }
    case 'documentTargetForSourceOffset': {
      const source = sourceContentsForPath(workspace, query.filePath)
      return {
        ...query,
        offset: utf16OffsetToUtf8Offset(source, query.offset),
        context: query.context
          ? {
              selectedStartOffset: utf16OffsetToUtf8Offset(
                source,
                query.context.selectedStartOffset
              ),
              selectedEndOffset: utf16OffsetToUtf8Offset(
                source,
                query.context.selectedEndOffset
              ),
              originStartOffset:
                query.context.originStartOffset === undefined ||
                query.context.originStartOffset === null
                  ? undefined
                  : utf16OffsetToUtf8Offset(source, query.context.originStartOffset),
              originEndOffset:
                query.context.originEndOffset === undefined ||
                query.context.originEndOffset === null
                  ? undefined
                  : utf16OffsetToUtf8Offset(source, query.context.originEndOffset),
              direction: query.context.direction,
              intent: query.context.intent ?? undefined
            }
          : undefined
      }
    }
    case 'labelAttachTargetForSourceOffset': {
      const source = sourceContentsForPath(workspace, query.filePath)
      return {
        ...query,
        offset: utf16OffsetToUtf8Offset(source, query.offset)
      }
    }
    case 'sourceRangeToRenderedSelectionBoxes': {
      const source = sourceContentsForPath(workspace, query.filePath)
      return {
        ...query,
        startOffset: utf16OffsetToUtf8Offset(source, query.startOffset),
        endOffset: utf16OffsetToUtf8Offset(source, query.endOffset)
      }
    }
    case 'selectionLadderForSourceRange': {
      const source = sourceContentsForPath(workspace, query.filePath)
      return {
        ...query,
        startOffset: utf16OffsetToUtf8Offset(source, query.startOffset),
        endOffset: utf16OffsetToUtf8Offset(source, query.endOffset)
      }
    }
    default:
      return query
  }
}

function convertSourceCommandPlanResponse(
  source: string,
  response: unknown
): SourceCommandPlan | null {
  if (!isRecord(response) || !('sourceCommandPlan' in response)) {
    throw new Error('Tinymist sidecar response did not include a source command plan')
  }
  const plan = (response as unknown as SourceCommandPlanResponse).sourceCommandPlan
  if (plan === null) return null
  if (
    !isRecord(plan) ||
    !Array.isArray(plan.edits) ||
    typeof plan.selectionStartOffset !== 'number' ||
    typeof plan.selectionEndOffset !== 'number'
  ) {
    throw new Error('Tinymist sidecar returned an invalid source command plan')
  }
  const rawEdits = plan.edits.map((edit) => {
    if (
      !isRecord(edit) ||
      typeof edit.startOffset !== 'number' ||
      typeof edit.endOffset !== 'number' ||
      typeof edit.replacement !== 'string'
    ) {
      throw new Error('Tinymist sidecar returned an invalid source command edit')
    }
    return edit
  })
  let resultingSource = source
  for (const edit of [...rawEdits].sort((left, right) => right.startOffset - left.startOffset)) {
    const start = utf8OffsetToUtf16Offset(source, edit.startOffset)
    const end = utf8OffsetToUtf16Offset(source, edit.endOffset)
    resultingSource = resultingSource.slice(0, start) + edit.replacement + resultingSource.slice(end)
  }
  return {
    edits: rawEdits.map((edit) => ({
        startOffset: utf8OffsetToUtf16Offset(source, edit.startOffset),
        endOffset: utf8OffsetToUtf16Offset(source, edit.endOffset),
        replacement: edit.replacement
      })),
    selectionStartOffset: utf8OffsetToUtf16Offset(
      resultingSource,
      plan.selectionStartOffset
    ),
    selectionEndOffset: utf8OffsetToUtf16Offset(resultingSource, plan.selectionEndOffset)
  }
}

function expectMarkdownPastePlanResponse(response: unknown): MarkdownPastePlanResponse {
  if (!isRecord(response) || !isRecord(response.markdownPastePlan)) {
    throw new Error('Tinymist sidecar response did not include a markdown paste plan')
  }
  const plan = response.markdownPastePlan
  if (
    typeof plan.source !== 'string' ||
    !isRecord(plan.importedMath) ||
    typeof plan.importedMath.inline !== 'boolean' ||
    typeof plan.importedMath.display !== 'boolean'
  ) {
    throw new Error('Tinymist sidecar returned an invalid markdown paste plan')
  }
  return response as unknown as MarkdownPastePlanResponse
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

function expectRenderedPositionsResponse(response: unknown): RenderedPositionsResponse {
  if (!isRecord(response) || !Array.isArray(response.positions)) {
    throw new Error('Tinymist sidecar response did not include rendered positions')
  }

  return response as unknown as RenderedPositionsResponse
}

function expectBibliographyEntriesResponse(
  response: unknown
): BibliographyEntriesResponse {
  if (!isRecord(response) || !Array.isArray(response.bibliographyEntries)) {
    throw new Error('Tinymist sidecar response did not include bibliography entries')
  }
  for (const entry of response.bibliographyEntries) {
    if (
      !isRecord(entry) ||
      typeof entry.key !== 'string' ||
      typeof entry.citationSource !== 'string' ||
      (entry.title !== undefined && typeof entry.title !== 'string')
    ) {
      throw new Error('Tinymist sidecar returned an invalid bibliography entry')
    }
  }
  return response as unknown as BibliographyEntriesResponse
}

function expectRenderedSelectionBoxesResponse(
  response: unknown
): RenderedSelectionBoxesResponse {
  if (!isRecord(response) || !Array.isArray(response.boxes)) {
    throw new Error('Tinymist sidecar response did not include rendered selection boxes')
  }

  return response as unknown as RenderedSelectionBoxesResponse
}

function expectSourceRangeResponse(response: unknown): SourceRangeResponse {
  if (!isRecord(response) || !('range' in response)) {
    throw new Error('Tinymist sidecar response did not include a source range')
  }

  return response as unknown as SourceRangeResponse
}

function expectDocumentTargetResponse(response: unknown): DocumentTargetResponse {
  if (!isRecord(response) || !('target' in response)) {
    throw new Error('Tinymist sidecar response did not include a document target')
  }

  return response as unknown as DocumentTargetResponse
}

function expectSourceRangesResponse(response: unknown): SourceRangesResponse {
  if (!isRecord(response) || !Array.isArray(response.ranges)) {
    throw new Error('Tinymist sidecar response did not include source ranges')
  }

  return response as unknown as SourceRangesResponse
}

function convertSourceRangeResponse(
  workspace: WorkspaceState,
  response: unknown
): SourceRangeResponse {
  const { range } = expectSourceRangeResponse(response)
  if (!range) {
    return { range }
  }

  return {
    range: convertSourceRangeFromUtf8Offsets(workspace, range)
  }
}

function requireSourceRange(workspace: WorkspaceState, response: unknown): SourceRange {
  const range = convertSourceRangeResponse(workspace, response).range
  if (!range) {
    throw new Error('Tinymist sidecar did not return a document prefix range')
  }
  return range
}

function convertDocumentTargetResponse(
  workspace: WorkspaceState,
  response: unknown
): DocumentTargetResponse {
  const { target } = expectDocumentTargetResponse(response)
  if (!target) {
    return { target }
  }

  return {
    target: {
      kind: target.kind,
      range: convertSourceRangeFromUtf8Offsets(workspace, target.range),
      ...(target.paired
        ? {
            paired: {
              kind: target.paired.kind,
              contentRange: convertSourceRangeFromUtf8Offsets(
                workspace,
                target.paired.contentRange
              )
            }
          }
        : {}),
      ...(target.openEnded ? { openEnded: true } : {})
    }
  }
}

function convertSourceRangesResponse(
  workspace: WorkspaceState,
  response: unknown
): SourceRangesResponse {
  const { ranges } = expectSourceRangesResponse(response)

  return {
    ranges: ranges.map((range) => convertSourceRangeFromUtf8Offsets(workspace, range))
  }
}

function convertSourceRangeFromUtf8Offsets(
  workspace: WorkspaceState,
  range: SourceRange
): SourceRange {
  return {
    filePath: range.filePath,
    start: convertSourcePositionFromUtf8Offset(workspace, range.start),
    end: convertSourcePositionFromUtf8Offset(workspace, range.end)
  }
}

function convertSourcePositionFromUtf8Offset(
  workspace: WorkspaceState,
  position: SourceRange['start']
): SourceRange['start'] {
  const source = sourceContentsForPath(workspace, position.path)
  const offset = utf8OffsetToUtf16Offset(source, position.offset)
  const prefix = source.slice(0, offset)
  const lastLineBreak = prefix.lastIndexOf('\n')

  return {
    path: position.path,
    offset,
    line: countLineBreaks(prefix),
    column: lastLineBreak === -1 ? offset : offset - lastLineBreak - 1
  }
}

function expectRenderedSvgPagesResponse(response: unknown): RenderedSvgPagesResponse {
  if (!isRecord(response) || !Array.isArray(response.pages)) {
    throw new Error('Tinymist sidecar response did not include rendered SVG pages')
  }

  return response as unknown as RenderedSvgPagesResponse
}

function expectIncrementalSvgFrameResponse(response: unknown): IncrementalSvgFrameResponse {
  if (!isRecord(response) || !isRecord(response.incrementalSvgFrame)) {
    throw new Error('Tinymist sidecar response did not include an incremental SVG frame')
  }

  const { incrementalSvgFrame } = response
  if (
    typeof incrementalSvgFrame.sourceRevision !== 'number' ||
    (incrementalSvgFrame.frameKind !== 'new' &&
      incrementalSvgFrame.frameKind !== 'diff-v1') ||
    typeof incrementalSvgFrame.byteLength !== 'number' ||
    typeof incrementalSvgFrame.frameBase64 !== 'string'
  ) {
    throw new Error('Tinymist sidecar response included an invalid incremental SVG frame')
  }

  return response as unknown as IncrementalSvgFrameResponse
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function formatExitStatus(code: number | null, signal: string | null): string {
  if (code !== null) {
    return `code ${code}`
  }

  return `signal ${signal ?? 'unknown'}`
}
