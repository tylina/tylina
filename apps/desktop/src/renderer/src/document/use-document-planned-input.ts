import type { SourceEditPlan } from '@tylina/document-intelligence'
import { useRef, type MutableRefObject } from 'react'

import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorState } from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'

type PlannedInputProvider = Pick<
  TylinaApi['documentIntelligence'],
  'prepareSourceEdit' | 'prepareSourceCommand'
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

interface ListContinuationSession {
  id: number
  filePath: string
  offset: number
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
  const listContinuationRef = useRef<ListContinuationSession | null>(null)
  const nextSessionIdRef = useRef(0)

  function insertText(text: string): unknown {
    if (!text) {
      return null
    }

    const beforeState = editorStateRef.current
    const listContinuationStart = text === '\n'
      ? createListContinuationStart(beforeState)
      : null
    const activeSession = sessionRef.current
    if (
      activeSession &&
      (text.includes('\n') || activeSession.initialSource === text)
    ) {
      sessionRef.current = null
    }
    if (text.includes('\n')) {
      listContinuationRef.current = null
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

    if (listContinuationStart && documentIntelligence) {
      const session: ListContinuationSession = {
        id: ++nextSessionIdRef.current,
        filePath: listContinuationStart.filePath,
        offset: listContinuationStart.offset + 1
      }
      listContinuationRef.current = session
      const source =
        listContinuationStart.source.slice(0, listContinuationStart.offset) +
        '\n' +
        listContinuationStart.source.slice(listContinuationStart.offset)
      void continueList(session, {
        source,
        startOffset: session.offset,
        endOffset: session.offset
      })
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

  async function continueList(
    session: ListContinuationSession,
    current: { source: string; startOffset: number; endOffset: number }
  ): Promise<void> {
    if (!documentIntelligence) return
    let request = current
    while (listContinuationRef.current?.id === session.id) {
      const plan = await documentIntelligence.prepareSourceCommand({
        ...request,
        command: 'continueList'
      }).catch(() => null)
      if (listContinuationRef.current?.id !== session.id) return
      const latest = readListContinuationState(session, editorStateRef.current)
      if (!latest) {
        listContinuationRef.current = null
        return
      }
      if (
        latest.source !== request.source ||
        latest.startOffset !== request.startOffset ||
        latest.endOffset !== request.endOffset
      ) {
        request = latest
        continue
      }
      if (!plan) {
        listContinuationRef.current = null
        return
      }
      const result = sourceCommands.applySourceCommandPlanPreservingSelection({
        expectedSource: request.source,
        plan
      })
      if (isAppliedSourceEdit(result)) {
        listContinuationRef.current = null
        return
      }
      const rebased = readListContinuationState(session, editorStateRef.current)
      if (!rebased || rebased.source === request.source) {
        listContinuationRef.current = null
        return
      }
      request = rebased
    }
  }

  return {
    insertText,
    commitComposition,
    cancel() {
      sessionRef.current = null
      listContinuationRef.current = null
    }
  }
}

function createListContinuationStart(
  state: EditorState
): { filePath: string; offset: number; source: string } | null {
  const range = state.selectedSourceRange
  const source = range ? state.workspace.files[range.filePath]?.contents : undefined
  if (
    !range ||
    source === undefined ||
    range.start.offset !== range.end.offset ||
    state.documentComposition ||
    state.sourceLensPreview
  ) return null
  return { filePath: range.filePath, offset: range.start.offset, source }
}

function readListContinuationState(
  session: ListContinuationSession,
  state: EditorState
): { source: string; startOffset: number; endOffset: number } | null {
  const range = state.selectedSourceRange
  const source = state.workspace.files[session.filePath]?.contents
  if (
    !range ||
    source === undefined ||
    range.filePath !== session.filePath ||
    range.start.offset !== range.end.offset ||
    range.end.offset < session.offset ||
    source.slice(session.offset, range.end.offset).includes('\n') ||
    source.at(session.offset - 1) !== '\n'
  ) return null
  return {
    source,
    startOffset: session.offset,
    endOffset: session.offset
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
