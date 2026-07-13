import type { SourceEditPlan } from '@tylina/document-intelligence'
import { useRef, type MutableRefObject } from 'react'

import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorState } from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'

type PlannedInputProvider = Pick<
  TylinaApi['documentIntelligence'],
  'prepareSourceEdit'
>

interface PlannedInputSession {
  id: number
  filePath: string
  startOffset: number
  initialSource: string
  expectedSource: string
  requestedWorkspaceSource: string
  plan: SourceEditPlan | null
}

const DOCUMENT_PLANNED_MARKER_INPUTS = new Set(['=', '-', '+', '/'])

export interface DocumentPlannedInputController {
  insertText(text: string): unknown
  commitComposition(text: string): unknown
  cancel(): void
}

/**
 * Keeps character input synchronous while a provider prepares a richer source edit.
 *
 * The renderer only tracks the exact text it inserted. Typst syntax and the editable
 * slot are owned by the provider plan. If more text arrives before the plan, it is
 * rebased into that slot instead of being delayed or dropped.
 */
export function useDocumentPlannedInput({
  documentIntelligence,
  editorStateRef,
  sourceCommands
}: {
  documentIntelligence: PlannedInputProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  sourceCommands: DocumentSourceCommands
}): DocumentPlannedInputController {
  const sessionRef = useRef<PlannedInputSession | null>(null)
  const nextSessionIdRef = useRef(0)

  function insertText(text: string): unknown {
    if (!text) {
      return null
    }

    const activeSession = sessionRef.current
    if (
      activeSession &&
      (text.includes('\n') || activeSession.initialSource === text)
    ) {
      sessionRef.current = null
    }

    const continuingSession = sessionRef.current
    const canContinue = continuingSession
      ? sessionMatchesCurrentState(continuingSession, editorStateRef.current)
      : false
    const start = createPlannedInputStart(editorStateRef.current, text)
    const result = sourceCommands.insertText(text)
    if (!isAppliedSourceEdit(result)) {
      if (continuingSession) {
        sessionRef.current = null
      }
      return result
    }

    if (continuingSession) {
      if (!canContinue) {
        sessionRef.current = null
        return result
      }
      continuingSession.expectedSource += text
      tryApplyPlan(continuingSession)
      return result
    }

    if (!start || !documentIntelligence) {
      return result
    }

    const session: PlannedInputSession = {
      id: ++nextSessionIdRef.current,
      filePath: start.filePath,
      startOffset: start.startOffset,
      initialSource: text,
      expectedSource: text,
      requestedWorkspaceSource:
        editorStateRef.current.workspace.files[start.filePath]?.contents ?? '',
      plan: null
    }
    sessionRef.current = session
    const state = editorStateRef.current
    void documentIntelligence
      .prepareSourceEdit({
        workspace: state.workspace,
        filePath: session.filePath,
        startOffset: session.startOffset,
        endOffset: session.startOffset + session.initialSource.length,
        replacement: session.initialSource
      })
      .then((plan) => {
        if (sessionRef.current?.id !== session.id) {
          return
        }
        if (plan.selectionOffset === undefined) {
          sessionRef.current = null
          return
        }
        session.plan = plan
        tryApplyPlan(session)
      })
      .catch(() => {
        if (sessionRef.current?.id === session.id) {
          sessionRef.current = null
        }
      })
    return result
  }

  function commitComposition(text: string): unknown {
    const session = sessionRef.current
    const result = sourceCommands.commitComposition(text)
    if (!session || !isAppliedSourceEdit(result)) {
      return result
    }

    const expectedSource = `${session.expectedSource}${text}`
    const nextSession = { ...session, expectedSource }
    if (!sessionMatchesCurrentState(nextSession, editorStateRef.current)) {
      sessionRef.current = null
      return result
    }
    session.expectedSource = expectedSource
    tryApplyPlan(session)
    return result
  }

  function tryApplyPlan(session: PlannedInputSession): void {
    const plan = session.plan
    if (!plan || plan.selectionOffset === undefined) {
      return
    }
    if (editorStateRef.current.documentComposition) {
      return
    }
    if (!sessionMatchesCurrentState(session, editorStateRef.current)) {
      sessionRef.current = null
      return
    }

    const tail = session.expectedSource.slice(session.initialSource.length)
    const replaceStartOffset = plan.replaceStartOffset ?? session.startOffset
    const requestedEndOffset = session.startOffset + session.initialSource.length
    const replaceEndOffset = plan.replaceEndOffset ?? requestedEndOffset
    if (
      replaceStartOffset > session.startOffset ||
      replaceEndOffset < requestedEndOffset ||
      replaceEndOffset > session.requestedWorkspaceSource.length
    ) {
      sessionRef.current = null
      return
    }
    const expectedSource =
      session.requestedWorkspaceSource.slice(replaceStartOffset, session.startOffset) +
      session.expectedSource +
      session.requestedWorkspaceSource.slice(requestedEndOffset, replaceEndOffset)
    const replacement =
      plan.replacement.slice(0, plan.selectionOffset) +
      tail +
      plan.replacement.slice(plan.selectionOffset)
    sourceCommands.applyPlannedInput({
      filePath: session.filePath,
      startOffset: replaceStartOffset,
      expectedSource,
      replacement,
      selectionOffset: plan.selectionOffset + tail.length
    })
    sessionRef.current = null
  }

  return {
    insertText,
    commitComposition,
    cancel() {
      sessionRef.current = null
    }
  }
}

function createPlannedInputStart(
  state: EditorState,
  text: string
): { filePath: string; startOffset: number } | null {
  const range = state.selectedSourceRange
  if (
    !DOCUMENT_PLANNED_MARKER_INPUTS.has(text) ||
    !range ||
    range.start.offset !== range.end.offset ||
    state.documentComposition ||
    state.sourceLensPreview
  ) {
    return null
  }
  return { filePath: range.filePath, startOffset: range.start.offset }
}

function sessionMatchesCurrentState(
  session: PlannedInputSession,
  state: EditorState
): boolean {
  const range = state.selectedSourceRange
  const source = state.workspace.files[session.filePath]?.contents
  const endOffset = session.startOffset + session.expectedSource.length
  return Boolean(
    range &&
      source !== undefined &&
      range.filePath === session.filePath &&
      range.start.offset === endOffset &&
      range.end.offset === endOffset &&
      source.slice(session.startOffset, endOffset) === session.expectedSource
  )
}

function isAppliedSourceEdit(value: unknown): value is { status: 'applied' } {
  return Boolean(
    value &&
      typeof value === 'object' &&
      'status' in value &&
      value.status === 'applied'
  )
}
