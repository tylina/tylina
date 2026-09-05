import {
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react'

import type {
  WorkspaceAgentApi,
  WorkspaceAgentCatalog
} from '@tylina/editor-host/workspace-agent'

export interface WorkspaceAgentCatalogState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  catalog: WorkspaceAgentCatalog | null
  error: string | null
  refresh(): void
}

export function useWorkspaceAgentCatalog({
  api,
  enabled
}: {
  api?: WorkspaceAgentApi
  enabled: boolean
}): WorkspaceAgentCatalogState {
  const [state, setState] = useState<Omit<WorkspaceAgentCatalogState, 'refresh'>>({
    status: 'idle',
    catalog: null,
    error: null
  })
  const requestRef = useRef(0)
  const isDisposedRef = useRef(false)

  const load = useCallback(() => {
    if (!api) return
    const request = requestRef.current + 1
    requestRef.current = request
    setState((current) => ({
      status: 'loading',
      catalog: current.catalog,
      error: null
    }))
    void api.listAgents().then((catalog) => {
      if (isDisposedRef.current || requestRef.current !== request) return
      setState({
        status: 'ready',
        catalog,
        error: null
      })
    }).catch((error) => {
      if (isDisposedRef.current || requestRef.current !== request) return
      setState((current) => ({
        status: 'error',
        catalog: current.catalog,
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

  return {
    ...state,
    refresh: load
  }
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
