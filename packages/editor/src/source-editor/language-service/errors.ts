import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'

/** Engine resets cancel sibling language queries as an expected lifecycle transition. */
export function reportLanguageServiceError(message: string, error: unknown): void {
  if (!(error instanceof EngineOperationCancelled)) console.error(message, error)
}
