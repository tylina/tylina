import type { TylinaOwnedViewTarget, TylinaViewChange, TylinaViewState } from '@tylina/editor-host/view-control'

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
  const owners = new Map<TylinaOwnedViewTarget, { apply(value: TylinaViewChange['value']): void; value?: TylinaViewState[TylinaOwnedViewTarget] }>()
  const requireBinding = (scope?: string) => {
    if (!binding) throw new Error('The editor view is unavailable')
    if (scope !== undefined && binding.scope !== scope) throw new Error('The editor view is changing workspaces')
    return binding
  }
  const reset = () => {
    binding = null
    for (const request of pending) request.finish(new Error('The editor view or workspace changed'))
  }
  const readState = (): TylinaViewState => {
    const state = { ...requireBinding().state }
    for (const [target, owner] of owners) if (owner.value !== undefined) Object.assign(state, { [target]: owner.value })
    return state
  }
  const confirm = () => {
    if (!binding) return
    const state = readState()
    for (const request of pending) {
      if (state[request.change.target] === null) request.finish(new Error('The requested view is no longer available'))
      else if (state[request.change.target] === request.change.value) request.finish()
    }
  }
  function registerOwned<K extends TylinaOwnedViewTarget>(target: K, apply: (value: NonNullable<TylinaViewState[K]>) => void) {
    const owner = { apply: (value: TylinaViewChange['value']) => apply(value as NonNullable<TylinaViewState[K]>),
      value: undefined as TylinaViewState[K] | undefined }
    owners.set(target, owner)
    return {
      publish(value: TylinaViewState[K]) {
        if (owners.get(target) !== owner) return
        owner.value = value; confirm()
      },
      dispose() {
        if (owners.get(target) !== owner) return
        owners.delete(target); confirm()
      }
    }
  }
  return {
    registerOwned,
    register(target: 'agent' | 'terminal', apply: (value: boolean) => void) {
      return registerOwned(target, apply).dispose
    },
    applyOwned<K extends TylinaOwnedViewTarget>(target: K, value: NonNullable<TylinaViewState[K]>) {
      const owner = owners.get(target)
      if (!owner) throw new Error(`The ${target} view is not ready`)
      owner.apply(value)
    },
    publish(next: ViewControlBinding) {
      if (binding && binding.scope !== next.scope) reset()
      binding = { ...next, state: { ...next.state } }
      confirm()
    },
    read(scope?: string): TylinaViewState { requireBinding(scope); return readState() },
    async set(change: TylinaViewChange, signal?: AbortSignal, scope?: string): Promise<TylinaViewState> {
      signal?.throwIfAborted()
      const current = requireBinding(scope)
      if (readState()[change.target] === null) throw new Error(`The ${change.target} view is unavailable in this host`)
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
          else resolve(readState())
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
