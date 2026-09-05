import type {
  WorkspaceAgentListSessionsResponse
} from '@tylina/editor-host/workspace-agent'

export interface WorkspaceAgentSessionListCoordinator {
  run(
    key: string,
    request: () => Promise<WorkspaceAgentListSessionsResponse>
  ): Promise<WorkspaceAgentListSessionsResponse>
}

export function createWorkspaceAgentSessionListCoordinator():
WorkspaceAgentSessionListCoordinator {
  const pending = new Map<string, Promise<WorkspaceAgentListSessionsResponse>>()
  let tail: Promise<void> = Promise.resolve()

  return {
    run(key, request) {
      const existing = pending.get(key)
      if (existing) return existing

      const result = tail.then(request)
      pending.set(key, result)
      tail = result.then(() => undefined, () => undefined)
      const clear = (): void => {
        if (pending.get(key) === result) pending.delete(key)
      }
      void result.then(clear, clear)
      return result
    }
  }
}
