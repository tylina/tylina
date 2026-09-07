import type { WorkspaceState } from '@tylina/document-intelligence'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'

// Read-only protocol methods only. Compilation, export and edit planning are barriers.
const shareable = new Set<PropertyKey>([
  'inspectTable', 'inspectMermaid', 'inspectDocumentContext', 'inspectLink',
  'bibliographyEntries', 'documentNodes', 'documentReuseItems', 'inspectSlideDeck',
  'documentTargetForHit', 'resolveSourceRangeForHit', 'documentLinkTargetForHit',
  'documentTargetForSourceOffset', 'documentTargetForVisualNavigation',
  'renderedPositionsForSourceOffset', 'renderedSelectionBoxesForSourceRange',
  'renderedSelectionBoxesForSourceRanges', 'selectionLadderForSourceRange'
] satisfies Array<keyof TylinaApi['documentIntelligence']>)

/** Immutable snapshot identity, never revision numbers alone; no completed-result cache. */
export function createInflightQueries() {
  let snapshots = new WeakMap<WorkspaceState, Map<string, Promise<unknown>>>()
  return {
    isShareable: (method: PropertyKey) => shareable.has(method),
    barrier() { snapshots = new WeakMap() },
    run(workspace: WorkspaceState, method: PropertyKey, params: unknown[], start: () => Promise<unknown>): Promise<unknown> {
      let requests = snapshots.get(workspace)
      if (!requests) { requests = new Map(); snapshots.set(workspace, requests) }
      const key = JSON.stringify([method, ...params])
      let pending = requests.get(key)
      if (!pending) {
        // Admit immediately so a following edit cannot overtake this read.
        pending = start()
        requests.set(key, pending)
        const current = pending
        const finish = () => { if (requests.get(key) === current) requests.delete(key) }
        void pending.then(finish, finish)
      }
      // Consumers may decorate DTOs; they must not mutate another caller's response.
      return pending.then(value => structuredClone(value))
    }
  }
}
