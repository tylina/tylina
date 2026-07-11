import type { SourceEditorLanguageServiceSession } from '../../source-editor/language-service/session'
import { applySemanticTokenDeltaResponse } from '../../source-editor/semantic-tokens'
import type { SourceLensLanguageContext } from '../language-context'

export interface SourceLensSemanticTokensCacheEntry {
  resultId: string
  data: number[]
}

export function createSourceLensInlayHintCacheScope(
  context: SourceLensLanguageContext
): string {
  return `${context.sessionId}:${context.document.version}:${context.replaceRange.start}:${context.replaceRange.end}`
}

export async function requestSourceLensSemanticTokens({
  context,
  lastResultId,
  session,
  sourceSemanticTokensCache
}: {
  context: SourceLensLanguageContext
  lastResultId: string | null | undefined
  session: SourceEditorLanguageServiceSession
  sourceSemanticTokensCache: SourceLensSemanticTokensCacheEntry | null
}): Promise<unknown> {
  if (
    typeof lastResultId === 'string' &&
    lastResultId.length > 0 &&
    sourceSemanticTokensCache?.resultId === lastResultId
  ) {
    const deltaResponse = applySemanticTokenDeltaResponse({
      previousData: sourceSemanticTokensCache.data,
      response: await session.client.requestSemanticTokensFullDelta({
        document: context.document,
        previousResultId: lastResultId
      })
    })

    if (deltaResponse) {
      return deltaResponse
    }
  }

  return session.client.requestSemanticTokens({
    document: context.document
  })
}

export function createSourceSemanticTokensCacheEntry(
  response: unknown
): SourceLensSemanticTokensCacheEntry | null {
  if (
    typeof response === 'object' &&
    response !== null &&
    'resultId' in response &&
    'data' in response &&
    typeof response.resultId === 'string' &&
    Array.isArray(response.data) &&
    response.data.every((token) => Number.isInteger(token) && token >= 0) &&
    response.data.length % 5 === 0
  ) {
    return {
      resultId: response.resultId,
      data: [...response.data]
    }
  }

  return null
}
