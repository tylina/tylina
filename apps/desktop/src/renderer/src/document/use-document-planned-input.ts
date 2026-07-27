import type {
  DocumentTarget,
  DocumentProgressiveInputKind,
  SourceCommandPlan,
  SourceEditPlan
} from '@tylina/document-intelligence'
import { useRef, type MutableRefObject } from 'react'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'

type PlannedInputProvider = Pick<
  TylinaApi['documentIntelligence'],
  'prepareSourceEdit' | 'prepareSourceCommand'
>

interface PlannedInputSession {
  id: number
  kind: 'marker' | 'textBoundary'
  historyGroup?: 'finish'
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
  insertedText: '\n' | '\n\n'
  insertionStartOffset: number
  insertionEndOffset: number
  requestStartOffset: number
  requestEndOffset: number
}

interface ListContinuationState {
  source: string
  startOffset: number
  endOffset: number
  selection: { start: number; end: number }
}

interface ProgressiveInputSession {
  id: number
  filePath: string
  startOffset: number
  kind: DocumentProgressiveInputKind
  typedText: string
  expectedSource: string
  requestId: number
}

interface TextInputPlanningTarget {
  filePath: string
  offset: number
  sourceRevision: number
}

const DOCUMENT_PLANNED_MARKER_INPUTS = new Set(['=', '-', '+', '/'])

export interface DocumentPlannedInputController {
  insertText(text: string): unknown
  commitComposition(text: string): unknown
  noteDocumentTarget(target: DocumentTarget | null): void
  isProgressiveInputActive(): boolean
  deleteProgressiveInputBackward(): boolean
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
  const progressiveInputRef = useRef<ProgressiveInputSession | null>(null)
  const listContinuationRef = useRef<ListContinuationSession | null>(null)
  const textInputPlanningTargetRef = useRef<TextInputPlanningTarget | null>(null)
  const nextSessionIdRef = useRef(0)

  function insertText(text: string): unknown {
    if (!text) {
      return null
    }

    const beforeState = editorStateRef.current
    let progressiveSession = progressiveInputRef.current
    if (
      progressiveSession &&
      !progressiveSessionOwnsCurrentState(progressiveSession, beforeState)
    ) {
      progressiveInputRef.current = null
      progressiveSession = null
    }
    const progressiveStart = progressiveSession
      ? null
      : createProgressiveInputStart(beforeState, text)
    if (progressiveSession || progressiveStart) {
      abandonPlannedInputSession()
      finishListContinuation(listContinuationRef.current)
      const synchronousText = progressiveSession
        ? synchronousProgressiveText(progressiveSession.kind, text)
        : progressiveStart!.synchronousText
      const result = progressiveSession &&
        !progressiveSessionMatchesCurrentState(progressiveSession, beforeState)
        ? sourceCommands.applyPlannedInput({
            filePath: progressiveSession.filePath,
            startOffset: progressiveSession.startOffset,
            expectedSource: progressiveSession.expectedSource,
            replacement: progressiveSession.expectedSource + synchronousText,
            selectionOffset: progressiveSession.expectedSource.length + synchronousText.length
          })
        : sourceCommands.insertText(synchronousText)
      if (!isAppliedSourceEdit(result)) {
        progressiveInputRef.current = null
        return result
      }
      const session = progressiveSession ?? {
        id: ++nextSessionIdRef.current,
        filePath: progressiveStart!.filePath,
        startOffset: progressiveStart!.startOffset,
        kind: progressiveStart!.kind,
        typedText: '',
        expectedSource: '',
        requestId: 0
      }
      session.typedText += text
      session.expectedSource += synchronousText
      progressiveInputRef.current = session
      requestProgressiveInputPlan(session)
      return result
    }

    const enterText = text === '\n' || text === '\n\n' ? text : null
    const listContinuationStart = enterText
      ? createListContinuationStart(beforeState)
      : null
    const startsListContinuation = Boolean(
      listContinuationStart && enterText && documentIntelligence
    )
    let activeListContinuation = listContinuationRef.current
    if (text.includes('\n')) {
      finishListContinuation(activeListContinuation)
      activeListContinuation = null
    } else if (
      activeListContinuation &&
      !readListContinuationState(activeListContinuation, beforeState)
    ) {
      finishListContinuation(activeListContinuation)
      activeListContinuation = null
    }
    const activeSession = sessionRef.current
    if (
      activeSession &&
      (
        text.includes('\n') ||
        (
          activeSession.kind === 'marker' &&
          activeSession.initialSource === text
        )
      )
    ) {
      abandonPlannedInputSession(activeSession)
    }
    const continuingSession = sessionRef.current
    const canContinue = continuingSession
      ? sessionMatchesCurrentState(continuingSession, editorStateRef.current)
      : false
    const start = createPlannedInputStart(
      editorStateRef.current,
      text,
      textInputPlanningTargetRef.current
    )
    if (start?.usesTextInputTarget) {
      textInputPlanningTargetRef.current = null
    }
    const result = sourceCommands.insertText(text, {
      historyGroup: startsListContinuation
        ? 'start'
        : activeListContinuation
          ? 'continue'
          : undefined
    })
    if (!isAppliedSourceEdit(result)) {
      finishListContinuation(activeListContinuation)
      if (continuingSession) {
        abandonPlannedInputSession(continuingSession)
      }
      return result
    }

    if (
      startsListContinuation &&
      listContinuationStart &&
      enterText &&
      documentIntelligence
    ) {
      const insertionEndOffset = listContinuationStart.offset + enterText.length
      const expandedRequest = enterText === '\n\n'
      const session: ListContinuationSession = {
        id: ++nextSessionIdRef.current,
        filePath: listContinuationStart.filePath,
        insertedText: enterText,
        insertionStartOffset: listContinuationStart.offset,
        insertionEndOffset,
        requestStartOffset: expandedRequest
          ? listContinuationStart.offset
          : insertionEndOffset,
        requestEndOffset: insertionEndOffset
      }
      listContinuationRef.current = session
      const source =
        listContinuationStart.source.slice(0, listContinuationStart.offset) +
        enterText +
        listContinuationStart.source.slice(listContinuationStart.offset)
      void continueList(session, {
        source,
        startOffset: session.requestStartOffset,
        endOffset: session.requestEndOffset,
        selection: {
          start: insertionEndOffset,
          end: insertionEndOffset
        }
      })
    }

    if (continuingSession) {
      if (!canContinue) {
        abandonPlannedInputSession(continuingSession)
        return result
      }
      continuingSession.expectedSource += text
      tryApplyPlan(continuingSession)
      return result
    }

    if (!start || !documentIntelligence) {
      return result
    }

    requestPlannedInputPlan(start, text)
    return result
  }

  function requestPlannedInputPlan(
    start: {
      filePath: string
      startOffset: number
      kind?: PlannedInputSession['kind']
    },
    initialSource: string,
    historyGroup?: PlannedInputSession['historyGroup']
  ): void {
    if (!documentIntelligence) {
      return
    }
    const session: PlannedInputSession = {
      id: ++nextSessionIdRef.current,
      kind: start.kind ?? 'textBoundary',
      ...(historyGroup ? { historyGroup } : {}),
      filePath: start.filePath,
      startOffset: start.startOffset,
      initialSource,
      expectedSource: initialSource,
      requestedWorkspaceSource:
        editorStateRef.current.workspace.files[start.filePath]?.contents ?? '',
      plan: null
    }
    sessionRef.current = session
    const state = editorStateRef.current
    void documentIntelligence
      .prepareSourceEdit({
        workspace: createWorkspaceProviderInput(state.workspace),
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
          abandonPlannedInputSession(session)
          return
        }
        session.plan = plan
        tryApplyPlan(session)
      })
      .catch(() => {
        if (sessionRef.current?.id === session.id) {
          abandonPlannedInputSession(session)
        }
      })
  }

  function commitComposition(text: string): unknown {
    const compositionStart = createTextInputPlanningStart(
      editorStateRef.current,
      text,
      textInputPlanningTargetRef.current,
      true
    )
    if (compositionStart) {
      textInputPlanningTargetRef.current = null
    }
    const progressiveSession = progressiveInputRef.current
    if (
      progressiveSession &&
      (progressiveSessionMatchesCurrentState(progressiveSession, editorStateRef.current) ||
        progressiveSessionMatchesComposition(progressiveSession, editorStateRef.current))
    ) {
      finishListContinuation(listContinuationRef.current)
      const synchronousText = synchronousProgressiveText(progressiveSession.kind, text)
      const result = sourceCommands.commitComposition(synchronousText)
      if (!isAppliedSourceEdit(result)) {
        progressiveInputRef.current = null
        return result
      }
      progressiveSession.typedText += text
      progressiveSession.expectedSource += synchronousText
      requestProgressiveInputPlan(progressiveSession)
      return result
    }
    if (progressiveSession) {
      progressiveInputRef.current = null
    }

    const listContinuation = listContinuationRef.current
    const session = sessionRef.current
    const startsTextBoundaryHistory = Boolean(
      compositionStart && !listContinuation && !session
    )
    const result = sourceCommands.commitComposition(text, {
      historyGroup: startsTextBoundaryHistory
        ? 'start'
        : session?.historyGroup
          ? 'continue'
          : listContinuation
            ? 'continue'
            : undefined,
      continueTyping: Boolean(
        session && !session.historyGroup && !listContinuation
      )
    })
    if (listContinuation) {
      const latest = isAppliedSourceEdit(result)
        ? readListContinuationState(listContinuation, editorStateRef.current)
        : null
      if (latest) {
        void continueList(listContinuation, latest)
      } else {
        finishListContinuation(listContinuation)
      }
    }
    if (!session || !isAppliedSourceEdit(result)) {
      if (compositionStart && isAppliedSourceEdit(result)) {
        requestPlannedInputPlan(
          compositionStart,
          text,
          startsTextBoundaryHistory ? 'finish' : undefined
        )
      }
      return result
    }

    const expectedSource = `${session.expectedSource}${text}`
    const nextSession = { ...session, expectedSource }
    if (!sessionMatchesCurrentState(nextSession, editorStateRef.current)) {
      abandonPlannedInputSession(session)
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
      abandonPlannedInputSession(session)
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
      abandonPlannedInputSession(session)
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
    const result = sourceCommands.applyPlannedInput({
      filePath: session.filePath,
      startOffset: replaceStartOffset,
      expectedSource,
      replacement,
      selectionOffset: plan.selectionOffset + tail.length,
      historyGroup: session.historyGroup
    })
    sessionRef.current = null
    if (!isAppliedSourceEdit(result) && session.historyGroup) {
      sourceCommands.finishInputHistory(session.filePath)
    }
  }

  function requestProgressiveInputPlan(session: ProgressiveInputSession): void {
    if (!documentIntelligence) {
      progressiveInputRef.current = null
      return
    }
    if (!progressiveSessionOwnsCurrentState(session, editorStateRef.current)) {
      progressiveInputRef.current = null
      return
    }
    const requestId = ++session.requestId
    const state = editorStateRef.current
    void documentIntelligence.prepareSourceEdit({
      workspace: createWorkspaceProviderInput(state.workspace),
      filePath: session.filePath,
      startOffset: session.startOffset,
      endOffset: session.startOffset + session.expectedSource.length,
      replacement: session.typedText,
      documentInput: {
        kind: session.kind,
        typedText: session.typedText
      }
    }).then((plan) => {
      if (
        progressiveInputRef.current?.id !== session.id ||
        session.requestId !== requestId
      ) return
      applyProgressiveInputPlan(session, plan)
    }).catch(() => {
      if (
        progressiveInputRef.current?.id === session.id &&
        session.requestId === requestId
      ) {
        progressiveInputRef.current = null
      }
    })
  }

  function applyProgressiveInputPlan(
    session: ProgressiveInputSession,
    plan: SourceEditPlan
  ): void {
    const inputState = plan.documentInputState
    const selectionOffset = plan.selectionOffset
    if (
      !inputState ||
      selectionOffset === undefined ||
      plan.replaceStartOffset !== undefined ||
      plan.replaceEndOffset !== undefined ||
      editorStateRef.current.documentComposition ||
      !progressiveSessionOwnsCurrentState(session, editorStateRef.current)
    ) {
      if (!editorStateRef.current.documentComposition) {
        progressiveInputRef.current = null
      }
      return
    }

    if (
      plan.replacement !== session.expectedSource ||
      selectionOffset !== session.expectedSource.length
    ) {
      const result = sourceCommands.applyPlannedInput({
        filePath: session.filePath,
        startOffset: session.startOffset,
        expectedSource: session.expectedSource,
        replacement: plan.replacement,
        selectionOffset
      })
      if (!isAppliedSourceEdit(result)) {
        progressiveInputRef.current = null
        return
      }
    }

    if (inputState === 'continue') {
      session.expectedSource = plan.replacement
      progressiveInputRef.current = session
    } else {
      progressiveInputRef.current = null
    }
  }

  async function continueList(
    session: ListContinuationSession,
    current: ListContinuationState
  ): Promise<void> {
    if (!documentIntelligence) {
      finishListContinuation(session)
      return
    }
    let request = current
    while (listContinuationRef.current?.id === session.id) {
      const plan = await documentIntelligence.prepareSourceCommand({
        source: request.source,
        startOffset: request.startOffset,
        endOffset: request.endOffset,
        command: 'continueList'
      }).catch(() => null)
      if (listContinuationRef.current?.id !== session.id) return
      if (editorStateRef.current.documentComposition) return
      const latest = readListContinuationState(session, editorStateRef.current)
      if (!latest) {
        finishListContinuation(session)
        return
      }
      if (
        latest.source !== request.source ||
        latest.startOffset !== request.startOffset ||
        latest.endOffset !== request.endOffset ||
        latest.selection.start !== request.selection.start ||
        latest.selection.end !== request.selection.end
      ) {
        request = latest
        continue
      }
      if (!plan) {
        finishListContinuation(session)
        return
      }
      const result = session.insertedText === '\n\n'
        ? sourceCommands.applySourceCommandPlan({
            expectedSource: request.source,
            expectedSelection: request.selection,
            plan: rebaseListContinuationPlanSelection({
              plan,
              acceptedTailLength:
                request.selection.start - session.insertionEndOffset
            }),
            historyGroup: 'finish'
          })
        : sourceCommands.applySourceCommandPlanPreservingSelection({
            expectedSource: request.source,
            plan,
            historyGroup: 'finish'
          })
      if (isAppliedSourceEdit(result)) {
        listContinuationRef.current = null
        return
      }
      const rebased = readListContinuationState(session, editorStateRef.current)
      if (!rebased || rebased.source === request.source) {
        finishListContinuation(session)
        return
      }
      request = rebased
    }
  }

  function finishListContinuation(session: ListContinuationSession | null): void {
    if (!session || listContinuationRef.current?.id !== session.id) return
    listContinuationRef.current = null
    sourceCommands.finishInputHistory(session.filePath)
  }

  function abandonPlannedInputSession(
    session: PlannedInputSession | null = sessionRef.current
  ): void {
    if (!session || sessionRef.current?.id !== session.id) {
      return
    }
    sessionRef.current = null
    if (session.historyGroup) {
      sourceCommands.finishInputHistory(session.filePath)
    }
  }

  return {
    insertText,
    commitComposition,
    noteDocumentTarget(target) {
      const state = editorStateRef.current
      if (
        target?.kind === 'text' &&
        target.textInputPlanning &&
        target.range.start.offset === target.range.end.offset
      ) {
        textInputPlanningTargetRef.current = {
          filePath: target.range.filePath,
          offset: target.range.start.offset,
          sourceRevision: state.workspace.sourceRevision
        }
        return
      }
      if (
        textInputPlanningTargetRef.current &&
        textInputPlanningTargetRef.current.sourceRevision !==
          state.workspace.sourceRevision
      ) {
        textInputPlanningTargetRef.current = null
      }
    },
    isProgressiveInputActive() {
      const session = progressiveInputRef.current
      if (!session) return false
      if (!progressiveSessionOwnsCurrentState(session, editorStateRef.current)) {
        progressiveInputRef.current = null
        return false
      }
      return true
    },
    deleteProgressiveInputBackward() {
      const session = progressiveInputRef.current
      if (
        !session ||
        !progressiveSessionOwnsCurrentState(session, editorStateRef.current)
      ) {
        progressiveInputRef.current = null
        return false
      }
      const typedCharacters = [...session.typedText]
      typedCharacters.pop()
      const typedText = typedCharacters.join('')
      const replacement = canonicalProgressiveText(session.kind, typedText)
      const result = sourceCommands.applyPlannedInput({
        filePath: session.filePath,
        startOffset: session.startOffset,
        expectedSource: session.expectedSource,
        replacement,
        selectionOffset: replacement.length
      })
      if (!isAppliedSourceEdit(result)) {
        progressiveInputRef.current = null
        return false
      }
      session.requestId += 1
      if (!typedText) {
        progressiveInputRef.current = null
        return true
      }
      session.typedText = typedText
      session.expectedSource = replacement
      requestProgressiveInputPlan(session)
      return true
    },
    cancel() {
      abandonPlannedInputSession()
      progressiveInputRef.current = null
      textInputPlanningTargetRef.current = null
      finishListContinuation(listContinuationRef.current)
    }
  }
}

function createProgressiveInputStart(
  state: EditorState,
  text: string
): {
  filePath: string
  startOffset: number
  kind: DocumentProgressiveInputKind
  synchronousText: string
} | null {
  const range = state.selectedSourceRange
  const kind = progressiveInputKind(text)
  if (
    !kind ||
    !range ||
    range.start.offset !== range.end.offset ||
    state.documentComposition ||
    state.documentNodeDragPreview ||
    state.sourceLensPreview
  ) return null
  return {
    filePath: range.filePath,
    startOffset: range.start.offset,
    kind,
    synchronousText: synchronousProgressiveText(kind, text)
  }
}

function progressiveInputKind(text: string): DocumentProgressiveInputKind | null {
  if (text === '*') return 'strong'
  if (text === '_') return 'emph'
  if (text === '`') return 'raw'
  if (text === '\\') return 'escape'
  return null
}

function synchronousProgressiveText(
  kind: DocumentProgressiveInputKind,
  text: string
): string {
  if (kind === 'escape') {
    return text === '\\' ? '\\\\' : text
  }
  const delimiter = kind === 'strong'
    ? '*'
    : kind === 'emph'
      ? '_'
      : kind === 'raw'
        ? '`'
        : null
  if (!delimiter) return text
  let escaped = ''
  for (const character of text) {
    if (character === delimiter) escaped += '\\'
    escaped += character
  }
  return escaped
}

function canonicalProgressiveText(
  kind: DocumentProgressiveInputKind,
  typedText: string
): string {
  if (!typedText) return ''
  if (kind === 'escape') return typedText === '\\' ? '\\\\' : typedText
  return synchronousProgressiveText(kind, typedText)
}

function progressiveSessionMatchesCurrentState(
  session: ProgressiveInputSession,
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

function progressiveSessionOwnsCurrentState(
  session: ProgressiveInputSession,
  state: EditorState
): boolean {
  if (progressiveSessionMatchesCurrentState(session, state)) return true
  const range = state.selectedSourceRange
  const source = state.workspace.files[session.filePath]?.contents
  const endOffset = session.startOffset + session.expectedSource.length
  return Boolean(
    range &&
      source !== undefined &&
      range.filePath === session.filePath &&
      range.start.offset === session.startOffset &&
      range.end.offset === endOffset &&
      source.slice(session.startOffset, endOffset) === session.expectedSource
  )
}

function progressiveSessionMatchesComposition(
  session: ProgressiveInputSession,
  state: EditorState
): boolean {
  const composition = state.documentComposition
  const endOffset = session.startOffset + session.expectedSource.length
  return Boolean(
    composition &&
      composition.filePath === session.filePath &&
      composition.sourceRange.filePath === session.filePath &&
      composition.sourceRange.start.offset === endOffset &&
      composition.sourceRange.end.offset === endOffset &&
      composition.originalSource.slice(session.startOffset, endOffset) ===
        session.expectedSource
  )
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
    state.documentNodeDragPreview ||
    state.sourceLensPreview
  ) return null
  return { filePath: range.filePath, offset: range.start.offset, source }
}

function readListContinuationState(
  session: ListContinuationSession,
  state: EditorState
): ListContinuationState | null {
  const range = state.selectedSourceRange
  const source = state.workspace.files[session.filePath]?.contents
  if (
    !range ||
    source === undefined ||
    range.filePath !== session.filePath ||
    range.start.offset !== range.end.offset ||
    range.end.offset < session.insertionEndOffset ||
    source.slice(session.insertionStartOffset, session.insertionEndOffset) !==
      session.insertedText ||
    source.slice(session.insertionEndOffset, range.end.offset).includes('\n')
  ) return null
  return {
    source,
    startOffset: session.requestStartOffset,
    endOffset: session.requestEndOffset,
    selection: {
      start: range.start.offset,
      end: range.end.offset
    }
  }
}

function rebaseListContinuationPlanSelection({
  plan,
  acceptedTailLength
}: {
  plan: SourceCommandPlan
  acceptedTailLength: number
}): SourceCommandPlan {
  return {
    ...plan,
    selectionStartOffset: plan.selectionStartOffset + acceptedTailLength,
    selectionEndOffset: plan.selectionEndOffset + acceptedTailLength
  }
}

function createPlannedInputStart(
  state: EditorState,
  text: string,
  textInputTarget: TextInputPlanningTarget | null
): {
  filePath: string
  startOffset: number
  kind: PlannedInputSession['kind']
  usesTextInputTarget: boolean
} | null {
  const range = state.selectedSourceRange
  if (
    !range ||
    range.start.offset !== range.end.offset ||
    state.documentComposition ||
    state.documentNodeDragPreview ||
    state.sourceLensPreview
  ) {
    return null
  }
  if (DOCUMENT_PLANNED_MARKER_INPUTS.has(text)) {
    return {
      filePath: range.filePath,
      startOffset: range.start.offset,
      kind: 'marker',
      usesTextInputTarget: false
    }
  }
  const textInputStart = createTextInputPlanningStart(state, text, textInputTarget, false)
  return textInputStart
    ? { ...textInputStart, kind: 'textBoundary', usesTextInputTarget: true }
    : null
}

function createTextInputPlanningStart(
  state: EditorState,
  text: string,
  target: TextInputPlanningTarget | null,
  allowComposition: boolean
): { filePath: string; startOffset: number } | null {
  if (
    !target ||
    !text ||
    text.includes('\n') ||
    state.workspace.sourceRevision !== target.sourceRevision ||
    state.documentNodeDragPreview ||
    state.sourceLensPreview
  ) {
    return null
  }

  const range = allowComposition && state.documentComposition
    ? state.documentComposition.sourceRange
    : state.selectedSourceRange
  if (
    !range ||
    range.filePath !== target.filePath ||
    range.start.offset !== target.offset ||
    range.end.offset !== target.offset
  ) {
    return null
  }

  return { filePath: target.filePath, startOffset: target.offset }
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
