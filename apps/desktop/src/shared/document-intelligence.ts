import type {
  RenderedHit,
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'

export const DOCUMENT_INTELLIGENCE_CHANNELS = {
  compileToSvgPages: 'tylina:document-intelligence:compile-to-svg-pages',
  resolveSourceRangeForHit: 'tylina:document-intelligence:resolve-source-range-for-hit',
  renderedPositionsForSourceOffset:
    'tylina:document-intelligence:rendered-positions-for-source-offset'
} as const

export interface RenderedPosition {
  pageIndex: number
  x: number
  y: number
  height: number
}

export interface RenderedSvgPage {
  pageIndex: number
  pageSize: {
    width: number
    height: number
  }
  svg: string
}

export interface CompileToSvgPagesRequest {
  workspace: WorkspaceState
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
    compileToSvgPages(request: CompileToSvgPagesRequest): Promise<RenderedSvgPage[]>
    resolveSourceRangeForHit(
      request: ResolveSourceRangeForHitRequest
    ): Promise<SourceRange | null>
    renderedPositionsForSourceOffset(
      request: RenderedPositionsForSourceOffsetRequest
    ): Promise<RenderedPosition[]>
  }
}
