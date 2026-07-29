import {
  useCallback,
  useState,
  type FocusEventHandler
} from 'react'

import {
  resolveWorkspaceAgentMessageFlushInterval
} from './message-flush-policy'

export function useWorkspaceAgentMessageFlushPolicy(
  isVisible: boolean
): {
  messageFlushIntervalMs: number
  onFocusCapture: FocusEventHandler<HTMLDivElement>
  onBlurCapture: FocusEventHandler<HTMLDivElement>
} {
  const [hasAgentFocus, setHasAgentFocus] = useState(false)
  const onFocusCapture = useCallback(() => {
    setHasAgentFocus(true)
  }, [])
  const onBlurCapture = useCallback<FocusEventHandler<HTMLDivElement>>(
    (event) => {
      const nextTarget = event.relatedTarget
      if (
        nextTarget instanceof Node &&
        event.currentTarget.contains(nextTarget)
      ) return
      setHasAgentFocus(false)
    },
    []
  )

  return {
    messageFlushIntervalMs: resolveWorkspaceAgentMessageFlushInterval({
      isVisible,
      hasAgentFocus
    }),
    onFocusCapture,
    onBlurCapture
  }
}
