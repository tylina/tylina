import type {
  RenderedHit,
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'

export const DOCUMENT_INTELLIGENCE_CHANNELS = {
  resolveSourceRangeForHit: 'tylina:document-intelligence:resolve-source-range-for-hit',
  renderedPositionsForSourceOffset:
    'tylina:document-intelligence:rendered-positions-for-source-offset'
} as const

export interface RenderedPosition {
  pageIndex: number
  x: number
  y: number
}

export interface ResolveSourceRangeForHitRequest {
  workspace: WorkspaceState
  hit: RenderedHit
}

export interface RenderedPositionsForSourceOffsetRequest {
  workspace: WorkspaceState
  filePath: string
  offset: number
}

export interface TylinaApi {
  platform: string
  documentIntelligence: {
    resolveSourceRangeForHit(
      request: ResolveSourceRangeForHitRequest
    ): Promise<SourceRange | null>
    renderedPositionsForSourceOffset(
      request: RenderedPositionsForSourceOffsetRequest
    ): Promise<RenderedPosition[]>
  }
}
