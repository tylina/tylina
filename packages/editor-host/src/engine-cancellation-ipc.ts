import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'

/** Electron serializes Error as a message; preserve explicit cancellation as protocol data. */
export async function captureEngineCancellation(action: () => unknown): Promise<unknown> {
  try { return await action() }
  catch (error) {
    if (error instanceof EngineOperationCancelled) return { '$tylina:engine-cancelled': true }
    throw error
  }
}
export function unwrapEngineCancellation<T>(result: T): T {
  if (result && typeof result === 'object' && '$tylina:engine-cancelled' in result && result['$tylina:engine-cancelled'] === true) {
    throw new EngineOperationCancelled()
  }
  return result
}
