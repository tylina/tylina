import type { WorkspaceState } from '../index'
import type { SidecarTransportPerformanceObserver } from './restarting-sidecar-transport'

export interface TinymistSidecarProviderOptions {
  command: string
  args?: string[]
  cwd?: string
  workspace: WorkspaceState
}

export interface TinymistSidecarClientOptions {
  command: string
  args?: string[]
  cwd?: string
  restartAttempts?: number
  performanceObserver?: SidecarTransportPerformanceObserver
  observeOperation?: import('../protocol/engine-operation').ObserveEngineOperation
}
