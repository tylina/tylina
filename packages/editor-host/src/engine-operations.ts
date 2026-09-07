import type { ObserveEngineOperation, EngineProgress } from '@tylina/document-intelligence/protocol'

export type EngineLane = 'document' | 'commands' | 'language'
export interface SlowEngineOperation { id: number; lane: EngineLane; kind: string; progress?: EngineProgress }
export interface EngineOperationsApi {
  getSnapshot(): readonly SlowEngineOperation[]
  subscribe(listener: () => void): () => void
  cancel(id: number): void
}

/** Only slow operations publish UI state; fast queries never cause a React update. */
export function createEngineOperations(delayMs = 1000) {
  let nextId = 0
  let disposed = false
  let snapshot: readonly SlowEngineOperation[] = []
  const listeners = new Set<() => void>()
  const pending = new Map<number, {
    operation: SlowEngineOperation; cancel(): void; visible: boolean; timer: ReturnType<typeof setTimeout>
  }>()
  function publish() {
    const lanes = new Set<EngineLane>()
    const next = [...pending.values()].filter(({ visible, operation }) => {
      if (!visible || lanes.has(operation.lane)) return false
      lanes.add(operation.lane); return true
    }).map(({ operation }) => operation)
    if (next.length === snapshot.length && next.every((item, index) => item === snapshot[index])) return
    snapshot = next
    for (const listener of listeners) listener()
  }
  const api: EngineOperationsApi = {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    cancel(id) { pending.get(id)?.cancel() }
  }
  return {
    api,
    observe(lane: EngineLane): ObserveEngineOperation {
      return ({ kind, cancel }) => {
        if (disposed) return () => {}
        const id = ++nextId
        const entry = { operation: { id, lane, kind } as SlowEngineOperation, cancel, visible: false,
          timer: setTimeout(() => { entry.visible = true; publish() }, delayMs) }
        pending.set(id, entry)
        const finish = () => {
          clearTimeout(entry.timer)
          if (pending.delete(id) && entry.visible) publish()
        }
        finish.update = (progress: EngineProgress) => {
          if (!pending.has(id)) return
          const previous = entry.operation.progress
          if (previous?.phase === progress.phase && previous.completed === progress.completed && previous.total === progress.total) return
          entry.operation = { ...entry.operation, progress: { ...progress } }
          if (entry.visible) publish()
        }
        return finish
      }
    },
    dispose() {
      disposed = true
      for (const entry of pending.values()) clearTimeout(entry.timer)
      pending.clear(); publish(); listeners.clear()
    }
  }
}

export const ENGINE_OPERATION_CHANNELS = { snapshot: 'tylina:engine:snapshot', changed: 'tylina:engine:changed', cancel: 'tylina:engine:cancel' } as const
