import {
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react'

import type {
  WorkspaceAgentApi,
  WorkspaceAgentConfiguredMcpServer,
  WorkspaceAgentConfiguredMcpServerInput,
  WorkspaceAgentMcpConnectionTestResult
} from '@tylina/editor-host/workspace-agent'

export interface ConfiguredMcpServerSettingsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  servers: WorkspaceAgentConfiguredMcpServer[]
  error: string | null
  refresh(): void
  save(
    input: WorkspaceAgentConfiguredMcpServerInput
  ): Promise<WorkspaceAgentConfiguredMcpServer>
  remove(id: string): Promise<void>
  test(id: string): Promise<WorkspaceAgentMcpConnectionTestResult>
}

export function useConfiguredMcpServerSettings({
  api,
  enabled
}: {
  api?: WorkspaceAgentApi
  enabled: boolean
}): ConfiguredMcpServerSettingsState {
  const [state, setState] = useState<{
    status: ConfiguredMcpServerSettingsState['status']
    servers: WorkspaceAgentConfiguredMcpServer[]
    error: string | null
  }>({
    status: 'idle',
    servers: [],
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
    void api.listConfiguredMcpServers().then((servers) => {
      if (isDisposedRef.current || requestRef.current !== request) return
      setState({
        status: 'ready',
        servers,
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
    return api.onMcpServersChanged(load)
  }, [api, load])

  const save = useCallback(async (
    input: WorkspaceAgentConfiguredMcpServerInput
  ): Promise<WorkspaceAgentConfiguredMcpServer> => {
    if (!api) throw new Error('MCP server configuration is unavailable')
    const saved = await api.saveConfiguredMcpServer(input)
    if (!isDisposedRef.current) {
      setState((current) => ({
        status: 'ready',
        servers: upsertServer(current.servers, saved),
        error: null
      }))
    }
    return saved
  }, [api])

  const remove = useCallback(async (id: string): Promise<void> => {
    if (!api) throw new Error('MCP server configuration is unavailable')
    await api.removeConfiguredMcpServer({ id })
    if (!isDisposedRef.current) {
      setState((current) => ({
        status: 'ready',
        servers: current.servers.filter((server) => server.id !== id),
        error: null
      }))
    }
  }, [api])

  const test = useCallback(async (
    id: string
  ): Promise<WorkspaceAgentMcpConnectionTestResult> => {
    if (!api) throw new Error('MCP server configuration is unavailable')
    return api.testMcpServerConnection({ serverId: id })
  }, [api])

  return {
    ...state,
    refresh: load,
    save,
    remove,
    test
  }
}

function upsertServer(
  servers: WorkspaceAgentConfiguredMcpServer[],
  saved: WorkspaceAgentConfiguredMcpServer
): WorkspaceAgentConfiguredMcpServer[] {
  const index = servers.findIndex((server) => server.id === saved.id)
  if (index < 0) return [...servers, saved]
  return servers.map((server, currentIndex) =>
    currentIndex === index ? saved : server
  )
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
