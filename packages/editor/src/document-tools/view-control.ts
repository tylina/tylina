import type { TylinaViewChange, TylinaViewState } from '@tylina/editor-host/view-control'

export interface ViewControlBinding {
  scope: string
  state: TylinaViewState
  apply(change: TylinaViewChange): void
}
interface Pending {
  change: TylinaViewChange
  finish(error?: Error): void
}

/** Observes controller-owned React state. No second UI state or compilation queue. */
export function createViewControl(timeoutMs = 4_000) {
  let binding: ViewControlBinding | null = null
  const pending = new Set<Pending>()
  const owners = new Map<string, (value: boolean) => void>()
  const requireBinding = (scope?: string) => {
    if (!binding) throw new Error('The editor view is unavailable')
    if (scope !== undefined && binding.scope !== scope) throw new Error('The editor view is changing workspaces')
    return binding
  }
  const reset = () => {
    binding = null
    for (const request of pending) request.finish(new Error('The editor view or workspace changed'))
  }
  return {
    register(target: 'agent' | 'terminal', apply: (value: boolean) => void) {
      owners.set(target, apply)
      return () => { if (owners.get(target) === apply) owners.delete(target) }
    },
    applyOwned(target: 'agent' | 'terminal', value: boolean) {
      const apply = owners.get(target)
      if (!apply) throw new Error(`The ${target} view is not ready`)
      apply(value)
    },
    publish(next: ViewControlBinding) {
      if (binding && binding.scope !== next.scope) reset()
      binding = { ...next, state: { ...next.state } }
      for (const request of pending) {
        if (next.state[request.change.target] === request.change.value) request.finish()
      }
    },
    read(scope?: string): TylinaViewState { return { ...requireBinding(scope).state } },
    async set(change: TylinaViewChange, signal?: AbortSignal, scope?: string): Promise<TylinaViewState> {
      signal?.throwIfAborted()
      const current = requireBinding(scope)
      if (current.state[change.target] === null) throw new Error(`The ${change.target} view is unavailable in this host`)
      // A newer setting supersedes an outstanding opposite setting, even if the UI already has its value.
      for (const request of pending) {
        if (request.change.target === change.target && request.change.value !== change.value) {
          request.finish(new Error('The view request was superseded by a newer setting'))
        }
      }
      if (pending.size >= 64) throw new Error('Too many pending view requests')
      return new Promise<TylinaViewState>((resolve, reject) => {
        const request: Pending = { change, finish(error) {
          if (!pending.delete(request)) return
          clearTimeout(timer)
          signal?.removeEventListener('abort', abort)
          if (error) reject(error)
          else resolve({ ...requireBinding().state })
        } }
        const abort = () => request.finish(new Error('The view request was cancelled; an applied change is not rolled back'))
        const timer = setTimeout(() => request.finish(new Error('The editor did not confirm the requested view; read view.state before retrying')), timeoutMs)
        pending.add(request)
        signal?.addEventListener('abort', abort, { once: true })
        try {
          // Always dispatch: an earlier React update may still be pending even when observed state matches.
          current.apply(change)
          // A no-op still needs a controller publication before its result is reported as observed.
        } catch (error) { request.finish(error instanceof Error ? error : new Error(String(error))) }
      })
    },
    reset
  }
}
