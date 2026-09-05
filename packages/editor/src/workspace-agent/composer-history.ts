import {
  useCallback,
  useEffect,
  useRef,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject
} from 'react'

import type {
  WorkspaceAgentConversationState
} from './session-state'

const MAX_PROMPT_HISTORY_ENTRIES = 100
const PROMPT_INPUT_COALESCE_MS = 700

export interface WorkspaceAgentPromptSnapshot {
  value: string
  selectionStart: number
  selectionEnd: number
}

export interface WorkspaceAgentPromptHistory {
  past: WorkspaceAgentPromptSnapshot[]
  present: WorkspaceAgentPromptSnapshot
  future: WorkspaceAgentPromptSnapshot[]
  lastInput: {
    kind: 'insert' | 'delete' | 'replace'
    at: number
  } | null
}

export function createWorkspaceAgentPromptHistory(
  value: string,
  selectionStart = value.length,
  selectionEnd = selectionStart
): WorkspaceAgentPromptHistory {
  return {
    past: [],
    present: createPromptSnapshot(value, selectionStart, selectionEnd),
    future: [],
    lastInput: null
  }
}

export function recordWorkspaceAgentPrompt(
  history: WorkspaceAgentPromptHistory,
  snapshot: WorkspaceAgentPromptSnapshot,
  input?: {
    inputType: string
    at: number
  }
): WorkspaceAgentPromptHistory {
  const nextSnapshot = normalizePromptSnapshot(snapshot)
  if (nextSnapshot.value === history.present.value) {
    return {
      ...history,
      present: nextSnapshot
    }
  }

  const inputKind = input ? classifyPromptInput(input.inputType) : null
  const shouldCoalesce = Boolean(
    input &&
    inputKind &&
    history.lastInput?.kind === inputKind &&
    input.at - history.lastInput.at <= PROMPT_INPUT_COALESCE_MS &&
    history.future.length === 0
  )
  return {
    past: shouldCoalesce
      ? history.past
      : [...history.past, history.present].slice(
          -MAX_PROMPT_HISTORY_ENTRIES
        ),
    present: nextSnapshot,
    future: [],
    lastInput: inputKind && input
      ? { kind: inputKind, at: input.at }
      : null
  }
}

export function undoWorkspaceAgentPrompt(
  history: WorkspaceAgentPromptHistory
): WorkspaceAgentPromptHistory {
  const previous = history.past.at(-1)
  if (!previous) return history
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future].slice(
      0,
      MAX_PROMPT_HISTORY_ENTRIES
    ),
    lastInput: null
  }
}

export function redoWorkspaceAgentPrompt(
  history: WorkspaceAgentPromptHistory
): WorkspaceAgentPromptHistory {
  const next = history.future[0]
  if (!next) return history
  return {
    past: [...history.past, history.present].slice(
      -MAX_PROMPT_HISTORY_ENTRIES
    ),
    present: next,
    future: history.future.slice(1),
    lastInput: null
  }
}

export function useWorkspaceAgentComposerHistory({
  sessionId,
  prompt,
  inputRef,
  updateSession
}: {
  sessionId: string | null
  prompt: string
  inputRef: RefObject<HTMLTextAreaElement | null>
  updateSession(
    sessionId: string,
    update: (
      session: WorkspaceAgentConversationState
    ) => WorkspaceAgentConversationState
  ): void
}): {
  setPrompt(next: string | ((current: string) => string)): void
  applyInputEvent(
    event: ChangeEvent<HTMLTextAreaElement>
  ): WorkspaceAgentPromptSnapshot
  trackSelection(selectionStart: number, selectionEnd: number): void
  handleHistoryKeyDown(
    event: ReactKeyboardEvent<HTMLTextAreaElement>
  ): boolean
} {
  const historiesRef = useRef(new Map<string, WorkspaceAgentPromptHistory>())

  useEffect(() => {
    if (!sessionId) return
    const current = historiesRef.current.get(sessionId)
    if (!current || current.present.value !== prompt) {
      historiesRef.current.set(
        sessionId,
        createWorkspaceAgentPromptHistory(prompt)
      )
    }
  }, [prompt, sessionId])

  const setPrompt = useCallback((
    next: string | ((current: string) => string)
  ): void => {
    if (!sessionId) return
    updateSession(sessionId, (session) => {
      const value = typeof next === 'function'
        ? next(session.prompt)
        : next
      if (value === session.prompt) return session
      const history = ensurePromptHistory(
        historiesRef.current.get(sessionId),
        session.prompt
      )
      historiesRef.current.set(
        sessionId,
        recordWorkspaceAgentPrompt(history, {
          value,
          selectionStart: value.length,
          selectionEnd: value.length
        })
      )
      return { ...session, prompt: value }
    })
  }, [sessionId, updateSession])

  const applyInputEvent = useCallback((
    event: ChangeEvent<HTMLTextAreaElement>
  ): WorkspaceAgentPromptSnapshot => {
    const value = event.currentTarget.value
    const selectionStart = event.currentTarget.selectionStart ?? value.length
    const selectionEnd = event.currentTarget.selectionEnd ?? selectionStart
    const snapshot = { value, selectionStart, selectionEnd }
    if (!sessionId) return snapshot
    updateSession(sessionId, (session) => {
      const history = ensurePromptHistory(
        historiesRef.current.get(sessionId),
        session.prompt
      )
      historiesRef.current.set(
        sessionId,
        recordWorkspaceAgentPrompt(
          history,
          snapshot,
          {
            inputType:
              (event.nativeEvent as InputEvent).inputType || 'insertText',
            at: event.timeStamp
          }
        )
      )
      return value === session.prompt ? session : { ...session, prompt: value }
    })
    return snapshot
  }, [sessionId, updateSession])

  const trackSelection = useCallback((
    selectionStart: number,
    selectionEnd: number
  ): void => {
    if (!sessionId) return
    const history = historiesRef.current.get(sessionId) ??
      createWorkspaceAgentPromptHistory(prompt)
    historiesRef.current.set(sessionId, {
      ...history,
      present: createPromptSnapshot(
        history.present.value,
        selectionStart,
        selectionEnd
      )
    })
  }, [prompt, sessionId])

  const handleHistoryKeyDown = useCallback((
    event: ReactKeyboardEvent<HTMLTextAreaElement>
  ): boolean => {
    if (!sessionId) return false
    const direction = getPromptHistoryDirection(event)
    if (!direction) return false
    const current = historiesRef.current.get(sessionId) ??
      createWorkspaceAgentPromptHistory(prompt)
    const next = direction === 'undo'
      ? undoWorkspaceAgentPrompt(current)
      : redoWorkspaceAgentPrompt(current)
    if (next === current) return false

    event.preventDefault()
    event.stopPropagation()
    historiesRef.current.set(sessionId, next)
    updateSession(sessionId, (session) => ({
      ...session,
      prompt: next.present.value
    }))
    restorePromptSelection(inputRef, next.present)
    return true
  }, [inputRef, prompt, sessionId, updateSession])

  return {
    applyInputEvent,
    handleHistoryKeyDown,
    setPrompt,
    trackSelection
  }
}

function ensurePromptHistory(
  history: WorkspaceAgentPromptHistory | undefined,
  value: string
): WorkspaceAgentPromptHistory {
  return history?.present.value === value
    ? history
    : createWorkspaceAgentPromptHistory(value)
}

function getPromptHistoryDirection(
  event: ReactKeyboardEvent<HTMLTextAreaElement>
): 'undo' | 'redo' | null {
  const primary = event.metaKey || event.ctrlKey
  if (!primary || event.altKey) return null
  const key = event.key.toLocaleLowerCase()
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo'
  if (key === 'y' && !event.shiftKey) return 'redo'
  return null
}

function restorePromptSelection(
  inputRef: RefObject<HTMLTextAreaElement | null>,
  snapshot: WorkspaceAgentPromptSnapshot
): void {
  window.requestAnimationFrame(() => {
    inputRef.current?.setSelectionRange(
      snapshot.selectionStart,
      snapshot.selectionEnd
    )
  })
}

function createPromptSnapshot(
  value: string,
  selectionStart: number,
  selectionEnd: number
): WorkspaceAgentPromptSnapshot {
  return normalizePromptSnapshot({ value, selectionStart, selectionEnd })
}

function normalizePromptSnapshot(
  snapshot: WorkspaceAgentPromptSnapshot
): WorkspaceAgentPromptSnapshot {
  const selectionStart = Math.max(
    0,
    Math.min(snapshot.value.length, snapshot.selectionStart)
  )
  return {
    value: snapshot.value,
    selectionStart,
    selectionEnd: Math.max(
      selectionStart,
      Math.min(snapshot.value.length, snapshot.selectionEnd)
    )
  }
}

function classifyPromptInput(
  inputType: string
): 'insert' | 'delete' | 'replace' {
  if (inputType.startsWith('insert')) return 'insert'
  if (inputType.startsWith('delete')) return 'delete'
  return 'replace'
}
