export interface PagePoint {
  x: number
  y: number
}

export interface PageSize {
  width: number
  height: number
}

export interface RenderedHit {
  pageIndex: number
  pagePoint: PagePoint
  pageSize: PageSize
  pageOffset: PagePoint
  renderGeneration: number
  sourceRevision: number
}

export interface SourcePosition {
  path: string
  offset: number
  line: number
  column: number
}

export interface SourceRange {
  filePath: string
  start: SourcePosition
  end: SourcePosition
}

export interface DocumentIntelligenceProvider {
  resolveSourceRangeForHit(hit: RenderedHit): Promise<SourceRange | null> | SourceRange | null
}

export type SourceRangeResolution =
  | { status: 'resolved'; range: SourceRange }
  | { status: 'no-hit' }
  | { status: 'provider-unavailable' }
  | {
      status: 'stale-render'
      hitRenderGeneration: number
      currentRenderGeneration: number
      hitSourceRevision: number
      currentSourceRevision: number
    }

export type RenderedHitInput = RenderedHit & Record<string, unknown>

const forbiddenRenderedHitFields = [
  'textContent',
  'visibleText',
  'domTextIndex',
  'domTextOffset',
  'svgText',
  'textIndex'
]

export function createRenderedHit(input: RenderedHitInput): RenderedHit {
  for (const field of forbiddenRenderedHitFields) {
    if (field in input) {
      throw new Error(`Rendered hit must not include ${field}`)
    }
  }

  return {
    pageIndex: input.pageIndex,
    pagePoint: { ...input.pagePoint },
    pageSize: { ...input.pageSize },
    pageOffset: { ...input.pageOffset },
    renderGeneration: input.renderGeneration,
    sourceRevision: input.sourceRevision
  }
}

export async function resolveSourceRangeForHit({
  provider,
  hit,
  currentRenderGeneration,
  currentSourceRevision
}: {
  provider: DocumentIntelligenceProvider | null
  hit: RenderedHit
  currentRenderGeneration: number
  currentSourceRevision: number
}): Promise<SourceRangeResolution> {
  if (
    hit.renderGeneration !== currentRenderGeneration ||
    hit.sourceRevision !== currentSourceRevision
  ) {
    return {
      status: 'stale-render',
      hitRenderGeneration: hit.renderGeneration,
      currentRenderGeneration,
      hitSourceRevision: hit.sourceRevision,
      currentSourceRevision
    }
  }

  if (!provider) {
    return { status: 'provider-unavailable' }
  }

  const range = await provider.resolveSourceRangeForHit(hit)

  if (!range) {
    return { status: 'no-hit' }
  }

  return { status: 'resolved', range }
}
