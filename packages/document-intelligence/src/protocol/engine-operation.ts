/** An engine owns cancellation: observers must never replace it with Promise.race. */
export interface EngineOperation {
  kind: string
  cancel(): void
}
export type ObserveEngineOperation = (operation: EngineOperation) => () => void

export class EngineOperationCancelled extends Error {
  override name = 'AbortError'
  constructor() { super('Operation cancelled. Your edits are preserved.') }
}
