import { createContext, useContext, useLayoutEffect, useReducer, useRef, useState } from 'react'
import type { TylinaOwnedViewTarget, TylinaViewState } from '@tylina/editor-host/view-control'
import { createViewControl, type ViewControlBinding } from './view-control'

export function useViewControl(binding: ViewControlBinding) {
  const [control] = useState(() => createViewControl())
  const [, acknowledge] = useReducer((revision: number) => revision + 1, 0)
  useLayoutEffect(() => {
    control.publish({ ...binding, apply(change) { binding.apply(change); acknowledge() } })
  })
  useLayoutEffect(() => () => control.reset(), [control])
  return control
}

export const ViewControlContext = createContext<ReturnType<typeof createViewControl> | null>(null)

/** Bind the existing surface controller, including its focus/close lifecycle. */
export function useOwnedViewAction(target: 'agent' | 'terminal', apply: ((value: boolean) => void) | undefined) {
  const control = useContext(ViewControlContext)
  useLayoutEffect(() => apply ? control?.register(target, apply) : undefined, [control, target, apply])
}

/** Publish only committed controller state; an obsolete surface cannot overwrite a replacement owner. */
export function useOwnedViewState<K extends TylinaOwnedViewTarget>(target: K, value: TylinaViewState[K],
  apply: ((value: NonNullable<TylinaViewState[K]>) => void) | undefined) {
  const control = useContext(ViewControlContext)
  const action = useRef(apply)
  const ownerRef = useRef<{ publish(value: TylinaViewState[K]): void; dispose(): void } | null>(null)
  useLayoutEffect(() => { action.current = apply })
  const enabled = Boolean(apply)
  useLayoutEffect(() => {
    if (!control || !enabled) return
    const owner = control.registerOwned(target, (value) => action.current?.(value))
    ownerRef.current = owner
    return () => { if (ownerRef.current === owner) ownerRef.current = null; owner.dispose() }
  }, [control, target, enabled])
  useLayoutEffect(() => { ownerRef.current?.publish(value) })
}
