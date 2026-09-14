import type {
  DocumentFunctionArgumentMutation,
  DocumentNodeHierarchyDirection,
  DocumentNodeMovePosition,
  DocumentProgressiveInput,
  DocumentTargetContext,
  DocumentTargetDirection,
  DocumentVisualNavigationGranularity,
  LinkEditorModel,
  MathConversionMode,
  RenderedPosition,
  RenderedHit,
  SlideConstructorCandidate,
  SlideEditAction,
  SourceCommandKind,
  WorkspaceState
} from '../index'
import {
  sourceContentsForPath,
  utf16OffsetToUtf8Offset
} from './source-offset'
import type {
  MermaidEditorRangeRequest,
  InspectTheoremInsertionRequest,
  PrepareDocumentSetupRequest,
  PreparePreambleInsertionRequest,
  PreparePackagePrefixRequest,
  PrepareMathInsertionRequest,
  PrepareMermaidEditRequest,
  PrepareTheoremInsertionRequest,
  PrepareTableEditRequest,
  TableEditorRangeRequest
} from './visual-source-tool-requests'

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

export interface DocumentVisualTargetRequest {
  filePath: string
  offset: number
  direction: DocumentTargetDirection
  granularity: DocumentVisualNavigationGranularity
  origin?: Omit<RenderedPosition, 'kind'>
  preferredX?: number
  allowedFilePaths?: string[]
  context?: DocumentTargetContext
}

export interface PrepareSourceEditRequest {
  filePath: string
  startOffset: number
  endOffset: number
  replacement: string
  documentInput?: DocumentProgressiveInput
}

export interface PrepareSourceCommandRequest {
  source: string
  startOffset: number
  endOffset: number
  command: SourceCommandKind
  value?: string
}

export interface DocumentNodesRequest {
  filePath: string
}

export type DocumentReuseItemsRequest = DocumentNodesRequest

export interface PrepareDocumentReuseInsertionRequest extends DocumentNodesRequest {
  itemId: string
  targetSource: string
  startOffset: number
  endOffset: number
}

export interface PrepareDocumentNodeMoveRequest extends DocumentNodesRequest {
  nodeId: string
  targetId: string
  position: DocumentNodeMovePosition
}

export interface PrepareDocumentNodeHierarchyChangeRequest extends DocumentNodesRequest {
  nodeId: string
  direction: DocumentNodeHierarchyDirection
}

export interface PrepareDocumentNodeDuplicateRequest extends DocumentNodesRequest {
  nodeId: string
}

export interface PrepareFunctionArgumentMutationRequest extends DocumentNodesRequest {
  callStartOffset: number
  callEndOffset: number
  mutation: DocumentFunctionArgumentMutation
}

export interface PrepareMarkdownPasteRequest {
  filePath: string
  startOffset: number
  endOffset: number
  markdown: string
  mathConversionMode?: MathConversionMode
}

export interface PrepareContentPasteRequest {
  filePath: string
  startOffset: number
  endOffset: number
  text: string
  mathConversionMode?: MathConversionMode
}

export interface PrepareSlideEditRequest {
  filePath: string
  action: SlideEditAction
}

export interface DiscoverSlideConstructorsRequest {
  filePath: string
  candidates: SlideConstructorCandidate[]
  afterLogicalSlideIndex: number | null
}

export type SidecarQuery =
  | { kind: 'validateWorkspace' }
  | { kind: 'compileToSvgPages' }
  | { kind: 'renderPageSummary' }
  | { kind: 'renderPngPage'; pageIndex: number; ppi: number }
  | {
      kind: 'renderPngOverview'
      startPageIndex: number
      pageCount: number
      ppi: number
    }
  | { kind: 'bibliographyEntries' }
  | { kind: 'evaluateExpression'; expression: string }
  | { kind: 'compilePresentationModel' }
  | { kind: 'inspectBibliographyFile'; source: string }
  | ({ kind: 'documentNodes' } & DocumentNodesRequest)
  | ({ kind: 'documentReuseItems' } & DocumentReuseItemsRequest)
  | ({
      kind: 'prepareDocumentReuseInsertion'
    } & PrepareDocumentReuseInsertionRequest)
  | ({ kind: 'prepareDocumentNodeMove' } & PrepareDocumentNodeMoveRequest)
  | ({
      kind: 'prepareDocumentNodeHierarchyChange'
    } & PrepareDocumentNodeHierarchyChangeRequest)
  | ({ kind: 'prepareDocumentNodeDuplicate' } & PrepareDocumentNodeDuplicateRequest)
  | ({
      kind: 'prepareFunctionArgumentMutation'
    } & PrepareFunctionArgumentMutationRequest)
  | {
      kind: 'compileToIncrementalSvgFrame'
      full: boolean
      documentTargetProbe?: SourceOffsetRequest
    }
  | ({ kind: 'prepareSourceEdit' } & PrepareSourceEditRequest)
  | ({ kind: 'prepareSourceCommand' } & PrepareSourceCommandRequest)
  | ({ kind: 'prepareMarkdownPaste' } & PrepareMarkdownPasteRequest)
  | ({ kind: 'prepareContentPaste' } & PrepareContentPasteRequest)
  | ({ kind: 'prepareMathInsertion' } & PrepareMathInsertionRequest)
  | ({ kind: 'inspectTable' } & TableEditorRangeRequest)
  | ({ kind: 'prepareTableEdit' } & PrepareTableEditRequest)
  | ({ kind: 'inspectMermaid' } & MermaidEditorRangeRequest)
  | ({ kind: 'prepareMermaidEdit' } & PrepareMermaidEditRequest)
  | { kind: 'inspectSlideDeck'; filePath: string }
  | ({ kind: 'prepareSlideEdit' } & PrepareSlideEditRequest)
  | ({ kind: 'discoverSlideConstructors' } & DiscoverSlideConstructorsRequest)
  | ({ kind: 'prepareDocumentSetup' } & PrepareDocumentSetupRequest)
  | ({ kind: 'preparePreambleInsertion' } & PreparePreambleInsertionRequest)
  | ({ kind: 'preparePackagePrefix' } & PreparePackagePrefixRequest)
  | ({ kind: 'inspectTheoremInsertion' } & InspectTheoremInsertionRequest)
  | ({ kind: 'prepareTheoremInsertion' } & PrepareTheoremInsertionRequest)
  | { kind: 'sourceOffsetToRenderedPositions'; filePath: string; offset: number }
  | {
      kind: 'documentTargetForSourceOffset'
      filePath: string
      offset: number
      context?: DocumentTargetContext
    }
  | ({ kind: 'documentTargetForVisualNavigation' } & DocumentVisualTargetRequest)
  | {
      kind: 'inspectDocumentContext'
      filePath: string
      startOffset: number
      endOffset: number
      includeStructuralActions?: boolean
    }
  | { kind: 'documentPrefixRange'; filePath: string }
  | { kind: 'labelAttachTargetForSourceOffset'; filePath: string; offset: number }
  | {
      kind: 'sourceRangeToRenderedSelectionBoxes'
      filePath: string
      startOffset: number
      endOffset: number
    }
  | {
      kind: 'sourceRangesToRenderedSelectionBoxGroups'
      ranges: Array<{ filePath: string; startOffset: number; endOffset: number }>
    }
  | {
      kind: 'selectionLadderForSourceRange'
      filePath: string
      startOffset: number
      endOffset: number
    }
  | {
      kind: 'standaloneCopyCandidateForSourceRange'
      filePath: string
      startOffset: number
      endOffset: number
    }
  | {
      kind: 'resolveSourceRangeForHit'
      hit: RenderedHit
      mode?: 'exact' | 'nearest'
      allowedFilePaths?: string[]
    }
  | {
      kind: 'documentTargetForHit'
      hit: RenderedHit
      mode?: 'exact' | 'nearest'
      allowedFilePaths?: string[]
    }
  | { kind: 'documentLinkTargetForHit'; hit: RenderedHit }
  | {
      kind: 'inspectLink'
      filePath: string
      startOffset: number
      endOffset: number
    }
  | {
      kind: 'prepareLinkEdit'
      filePath: string
      startOffset: number
      endOffset: number
      model: LinkEditorModel
    }

export interface SidecarRequest {
  workspace: {
    rootPath: string
    mainFilePath: string
    experimentalFeatures?: WorkspaceState['experimentalFeatures']
    allowWorkspaceDisk: boolean
    /** Opt in to structured dependency requests; the caller supplies file bytes and retries. */
    resolveWorkspaceFiles?: boolean
    diskRevision?: string
    sourceRevision: number
    files: Array<{ path: string; contents: string }>
    resources: Array<{ path: string; contentsBase64: string }>
  }
  query: SidecarQuery
}

export interface SidecarServeRequest extends SidecarRequest {
  id: number
}

export interface SidecarServeResponse {
  id: number
  result?: unknown
  error?: string
}

export function createSidecarRequest(
  workspace: WorkspaceState,
  query: SidecarQuery
): SidecarRequest {
  const textResources = Object.values(workspace.files)
    .filter((file) => !file.path.endsWith('.typ'))
    .map((file) => ({
      path: file.path,
      contentsBase64: encodeTextResource(file.contents)
    }))
  return {
    workspace: {
      rootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath,
      ...(workspace.experimentalFeatures ? { experimentalFeatures: workspace.experimentalFeatures } : {}),
      allowWorkspaceDisk: workspace.rootAccess === 'filesystem',
      ...(workspace.diskRevision ? { diskRevision: workspace.diskRevision } : {}),
      sourceRevision: workspace.sourceRevision,
      files: Object.values(workspace.files)
        .filter((file) => file.path.endsWith('.typ'))
        .map((file) => ({ path: file.path, contents: file.contents }))
        .sort((left, right) => left.path.localeCompare(right.path)),
      resources: [
        ...Object.values(workspace.resources)
          .filter((resource) => typeof resource.contentsBase64 === 'string')
          .map((resource) => ({
            path: resource.path,
            contentsBase64: resource.contentsBase64 as string
          })),
        ...textResources
      ].sort((left, right) => left.path.localeCompare(right.path))
    },
    query: createRustSidecarQuery(workspace, query)
  }
}

function createRustSidecarQuery(workspace: WorkspaceState, query: SidecarQuery): SidecarQuery {
  switch (query.kind) {
    case 'compileToIncrementalSvgFrame': {
      const probe = query.documentTargetProbe
      if (!probe) return query
      const source = sourceContentsForPath(workspace, probe.filePath)
      return {
        ...query,
        documentTargetProbe: {
          ...probe,
          offset: utf16OffsetToUtf8Offset(source, probe.offset)
        }
      }
    }
    case 'prepareSourceCommand':
      return {
        ...query,
        startOffset: utf16OffsetToUtf8Offset(query.source, query.startOffset),
        endOffset: utf16OffsetToUtf8Offset(query.source, query.endOffset)
      }
    case 'prepareSlideEdit': {
      if (query.action.kind !== 'insertConstructor') return query
      const constructor = query.action.constructor
      return {
        ...query,
        action: {
          ...query.action,
          constructor: {
            ...constructor,
            selectionStartOffset: utf16OffsetToUtf8Offset(
              constructor.source,
              constructor.selectionStartOffset
            ),
            selectionEndOffset: utf16OffsetToUtf8Offset(
              constructor.source,
              constructor.selectionEndOffset
            )
          }
        }
      }
    }
    case 'prepareDocumentReuseInsertion':
      return {
        ...query,
        startOffset: utf16OffsetToUtf8Offset(query.targetSource, query.startOffset),
        endOffset: utf16OffsetToUtf8Offset(query.targetSource, query.endOffset)
      }
    case 'prepareSourceEdit': {
      const source = sourceContentsForPath(workspace, query.filePath)
      return {
        ...query,
        startOffset: utf16OffsetToUtf8Offset(source, query.startOffset),
        endOffset: utf16OffsetToUtf8Offset(source, query.endOffset)
      }
    }
    case 'prepareFunctionArgumentMutation': {
      const source = sourceContentsForPath(workspace, query.filePath)
      return {
        ...query,
        callStartOffset: utf16OffsetToUtf8Offset(source, query.callStartOffset),
        callEndOffset: utf16OffsetToUtf8Offset(source, query.callEndOffset),
        mutation: query.mutation.kind === 'remove'
          ? {
              ...query.mutation,
              argumentStartOffset: utf16OffsetToUtf8Offset(
                source,
                query.mutation.argumentStartOffset
              ),
              argumentEndOffset: utf16OffsetToUtf8Offset(
                source,
                query.mutation.argumentEndOffset
              )
            }
          : query.mutation
      }
    }
    case 'prepareMarkdownPaste':
    case 'prepareContentPaste':
    case 'prepareMathInsertion':
    case 'inspectTable':
    case 'prepareTableEdit':
    case 'inspectMermaid':
    case 'prepareMermaidEdit':
    case 'inspectLink':
    case 'prepareLinkEdit':
    case 'inspectTheoremInsertion':
    case 'prepareTheoremInsertion': {
      const source = sourceContentsForPath(workspace, query.filePath)
      return {
        ...query,
        startOffset: utf16OffsetToUtf8Offset(source, query.startOffset),
        endOffset: utf16OffsetToUtf8Offset(source, query.endOffset)
      }
    }
    case 'sourceOffsetToRenderedPositions': {
      const source = sourceContentsForPath(workspace, query.filePath)
      return { ...query, offset: utf16OffsetToUtf8Offset(source, query.offset) }
    }
    case 'documentTargetForSourceOffset':
    case 'documentTargetForVisualNavigation': {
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
      return { ...query, offset: utf16OffsetToUtf8Offset(source, query.offset) }
    }
    case 'inspectDocumentContext':
    case 'sourceRangeToRenderedSelectionBoxes':
    case 'selectionLadderForSourceRange':
    case 'standaloneCopyCandidateForSourceRange': {
      const source = sourceContentsForPath(workspace, query.filePath)
      return {
        ...query,
        startOffset: utf16OffsetToUtf8Offset(source, query.startOffset),
        endOffset: utf16OffsetToUtf8Offset(source, query.endOffset)
      }
    }
    case 'sourceRangesToRenderedSelectionBoxGroups':
      return {
        ...query,
        ranges: query.ranges.map((range) => {
          const source = sourceContentsForPath(workspace, range.filePath)
          return {
            ...range,
            startOffset: utf16OffsetToUtf8Offset(source, range.startOffset),
            endOffset: utf16OffsetToUtf8Offset(source, range.endOffset)
          }
        })
      }
    default:
      return query
  }
}

function encodeTextResource(source: string): string {
  const bytes = new TextEncoder().encode(source)
  const chunks: string[] = []
  for (let start = 0; start < bytes.length; start += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(start, start + 8192)))
  }
  return btoa(chunks.join(''))
}
