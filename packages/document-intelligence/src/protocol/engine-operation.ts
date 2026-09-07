/** An engine owns cancellation: observers must never replace it with Promise.race. */
export interface EngineOperation {
  kind: string
  cancel(): void
}
export interface EngineProgress {
  phase: 'queued' | 'initializing' | 'running' | 'files' | 'fonts' | 'packages' | 'dependencies'
  completed?: number
  total?: number
}
export type EngineOperationHandle = (() => void) & { update?(progress: EngineProgress): void }
export type ObserveEngineOperation = (operation: EngineOperation) => EngineOperationHandle

export function isEngineProgress(value: unknown): value is EngineProgress {
  if (!value || typeof value !== 'object' || !('phase' in value)
    || !['queued', 'initializing', 'running', 'files', 'fonts', 'packages', 'dependencies'].includes(String(value.phase))) return false
  if (!('completed' in value) && !('total' in value)) return true
  return 'completed' in value && 'total' in value && typeof value.completed === 'number' && typeof value.total === 'number'
    && Number.isSafeInteger(value.completed) && Number.isSafeInteger(value.total)
    && value.completed >= 0 && value.total > 0 && value.completed <= value.total
}

export class EngineOperationCancelled extends Error {
  override name = 'AbortError'
  constructor() { super('Operation cancelled. Your edits are preserved.') }
}
