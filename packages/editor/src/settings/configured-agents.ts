import {
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react'

import type {
  WorkspaceAgentApi,
  WorkspaceAgentConfiguredAgent,
  WorkspaceAgentConfiguredAgentInput,
  WorkspaceAgentConnectionTestResult
} from '@tylina/editor-host/workspace-agent'

export interface ConfiguredAgentSettingsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  agents: WorkspaceAgentConfiguredAgent[]
  error: string | null
  refresh(): void
  save(
    input: WorkspaceAgentConfiguredAgentInput
  ): Promise<WorkspaceAgentConfiguredAgent>
  remove(id: string): Promise<void>
  test(id: string): Promise<WorkspaceAgentConnectionTestResult>
}

export function useConfiguredAgentSettings({
  api,
  enabled
}: {
  api?: WorkspaceAgentApi
  enabled: boolean
}): ConfiguredAgentSettingsState {
  const [state, setState] = useState<{
    status: ConfiguredAgentSettingsState['status']
    agents: WorkspaceAgentConfiguredAgent[]
    error: string | null
  }>({
    status: 'idle',
    agents: [],
    error: null
  })
  const requestRef = useRef(0)
  const isDisposedRef = useRef(false)

  const load = useCallback(() => {
    if (!api) return
    const request = requestRef.current + 1
    requestRef.current = request
    setState((current) => ({
      ...current,
      status: 'loading',
      error: null
    }))
    void api.listConfiguredAgents().then((agents) => {
      if (isDisposedRef.current || requestRef.current !== request) return
      setState({
        status: 'ready',
        agents,
        error: null
      })
    }).catch((error) => {
      if (isDisposedRef.current || requestRef.current !== request) return
      setState((current) => ({
        ...current,
        status: 'error',
        error: formatError(error)
      }))
    })
  }, [api])

  useEffect(() => {
    isDisposedRef.current = false
    return () => {
      isDisposedRef.current = true
      requestRef.current += 1
    }
  }, [])

  useEffect(() => {
    if (api && enabled && state.status === 'idle') load()
  }, [api, enabled, load, state.status])

  useEffect(() => {
    if (!api) return
    return api.onCatalogChanged(load)
  }, [api, load])

  const save = useCallback(async (
    input: WorkspaceAgentConfiguredAgentInput
  ): Promise<WorkspaceAgentConfiguredAgent> => {
    if (!api) throw new Error('Agent configuration is unavailable')
    const saved = await api.saveConfiguredAgent(input)
    if (!isDisposedRef.current) {
      setState((current) => ({
        status: 'ready',
        agents: upsertConfiguredAgent(current.agents, saved),
        error: null
      }))
    }
    return saved
  }, [api])

  const remove = useCallback(async (id: string): Promise<void> => {
    if (!api) throw new Error('Agent configuration is unavailable')
    await api.removeConfiguredAgent({ id })
    if (!isDisposedRef.current) {
      setState((current) => ({
        status: 'ready',
        agents: current.agents.filter((agent) => agent.id !== id),
        error: null
      }))
    }
  }, [api])

  const test = useCallback(async (
    id: string
  ): Promise<WorkspaceAgentConnectionTestResult> => {
    if (!api) throw new Error('Agent configuration is unavailable')
    return api.testAgentConnection({ agentId: id })
  }, [api])

  return {
    ...state,
    refresh: load,
    save,
    remove,
    test
  }
}

function upsertConfiguredAgent(
  agents: WorkspaceAgentConfiguredAgent[],
  saved: WorkspaceAgentConfiguredAgent
): WorkspaceAgentConfiguredAgent[] {
  const index = agents.findIndex((agent) => agent.id === saved.id)
  if (index < 0) return [...agents, saved]
  return agents.map((agent, currentIndex) =>
    currentIndex === index ? saved : agent
  )
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
