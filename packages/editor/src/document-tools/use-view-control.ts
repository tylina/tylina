import { createContext, useContext, useLayoutEffect, useReducer, useState } from 'react'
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
