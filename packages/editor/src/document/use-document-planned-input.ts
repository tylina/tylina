import {
  encodeDocumentLiteralInput,
  type DocumentProgressiveInputKind,
  type DocumentTarget,
  type SourceEditPlan
} from '@tylina/document-intelligence'
import { useRef, type MutableRefObject } from 'react'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import { removeLastSourceGrapheme } from '../editor/source-text'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import {
  createDocumentSourceEditCandidate,
  validateDocumentSourceCommandCandidate
} from '../editor/source-repository/document-source-candidate'
import type { SourceLensDraft } from '../source-lens/model'
import {
  canInsertDocumentInlineRawTextDirectly,
  createDocumentInlineRawSourceLensDraft,
  inlineRawMarkupForDocumentTarget,
  resolveDocumentInlineRawInputTarget
} from './document-inline-raw-input'
import {
  captureDocumentInlineMarkupBreakTarget,
  createDocumentInlineMarkupBreakInput,
  type DocumentInlineMarkupBreakTarget
} from './document-inline-markup-break-input'
import {
  isInlineMarkupProgressiveInput,
  resolvePlannedReplacementRange
} from './document-planned-input-plan'
import {
  DOCUMENT_PARAGRAPH_BREAK_PENDING_SOURCE,
  canonicalProgressiveText,
  createListContinuationStart,
  createPlannedInputStart,
  createProgressiveInputStart,
  createTextInputPlanningStart,
  isAppliedSourceEdit,
  progressiveSessionMatchesComposition,
  progressiveSessionMatchesCurrentState,
  progressiveSessionOwnsCurrentState,
  readListContinuationState,
  rebaseListContinuationPlanSelection,
  sessionMatchesCurrentState,
  synchronousProgressiveText,
  type ListContinuationSession,
  type ListContinuationState,
  type PlannedInputSession,
  type ProgressiveInputSession,
  type TextInputPlanningTarget
} from './document-planned-input-model'
import {
  useDocumentSelectionReplacement
} from './use-document-selection-replacement'

type PlannedInputProvider = Pick<
  TylinaApi['documentIntelligence'],
  'prepareSourceEdit' | 'prepareSourceCommand' | 'validateWorkspace'
>

export interface DocumentPlannedInputController {
  insertText(text: string): unknown
  insertBreak(kind: 'line' | 'paragraph'): unknown
  pasteText(text: string): unknown
  commitComposition(text: string): unknown
  noteDocumentTarget(target: DocumentTarget | null): void
  isInlineRawInputActive(): boolean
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
  sourceCommands,
  openInputSourceLens
}: {
  documentIntelligence: PlannedInputProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  sourceCommands: DocumentSourceCommands
  openInputSourceLens?(draft: SourceLensDraft, text: string): boolean
}): DocumentPlannedInputController {
  const sessionRef = useRef<PlannedInputSession | null>(null)
  const progressiveInputRef = useRef<ProgressiveInputSession | null>(null)
  const listContinuationRef = useRef<ListContinuationSession | null>(null)
  const textInputPlanningTargetRef = useRef<TextInputPlanningTarget | null>(null)
  const inlineMarkupBreakTargetRef =
    useRef<DocumentInlineMarkupBreakTarget | null>(null)
  const nextSessionIdRef = useRef(0)
  const selectionReplacement = useDocumentSelectionReplacement({
    documentIntelligence,
    editorStateRef,
    inlineRawFallbackRef: textInputPlanningTargetRef,
    sourceCommands,
    openInputSourceLens,
    nextSessionId: () => ++nextSessionIdRef.current,
    beforeStart() {
      abandonPlannedInputSession()
      progressiveInputRef.current = null
      finishListContinuation(listContinuationRef.current)
    }
  })

  function insertText(text: string): unknown {
    if (!text) {
      return null
    }

    const selectionAttempt = selectionReplacement.insertText(text)
    if (selectionAttempt.handled) return selectionAttempt.result

    const inlineRawInput = handleInlineRawInput(text, 'typing')
    if (inlineRawInput.handled) return inlineRawInput.result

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
          activeSession.typedInitialText === text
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
    const synchronousText = enterText === '\n\n' && startsListContinuation
      ? DOCUMENT_PARAGRAPH_BREAK_PENDING_SOURCE
      : continuingSession
        ? encodeDocumentLiteralInput(text)
        : start?.synchronousText ?? encodeDocumentLiteralInput(text)
    const result = sourceCommands.insertText(synchronousText, {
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
      const insertionEndOffset = listContinuationStart.offset + synchronousText.length
      const expandedRequest = enterText === '\n\n'
      const session: ListContinuationSession = {
        id: ++nextSessionIdRef.current,
        filePath: listContinuationStart.filePath,
        pendingSource: synchronousText,
        paragraph: expandedRequest,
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
        synchronousText +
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
      continuingSession.expectedSource += synchronousText
      tryApplyPlan(continuingSession)
      return result
    }

    if (!start || !documentIntelligence) {
      return result
    }

    requestPlannedInputPlan(start, synchronousText, text)
    return result
  }

  function requestPlannedInputPlan(
    start: {
      filePath: string
      startOffset: number
      kind?: PlannedInputSession['kind']
      documentInputKind?: DocumentProgressiveInputKind
    },
    initialSource: string,
    typedInitialText = initialSource,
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
      typedInitialText,
      initialSource,
      expectedSource: initialSource,
      requestedWorkspaceSource:
        editorStateRef.current.workspace.files[start.filePath]?.contents ?? '',
      plan: null,
      validationRequestId: 0
    }
    sessionRef.current = session
    const state = editorStateRef.current
    void documentIntelligence
      .prepareSourceEdit({
        workspace: createWorkspaceProviderInput(state.workspace),
        filePath: session.filePath,
        startOffset: session.startOffset,
        endOffset: session.startOffset + session.initialSource.length,
        replacement: session.initialSource,
        ...(start.documentInputKind
          ? {
              documentInput: {
                kind: start.documentInputKind,
                typedText: session.typedInitialText
              }
            }
          : {})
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

  function insertBreak(kind: 'line' | 'paragraph'): unknown {
    const typedText = kind === 'paragraph' ? '\n\n' : '\n'
    const inlineRawInput = handleInlineRawInput(typedText, 'typing')
    if (inlineRawInput.handled) return inlineRawInput.result

    if (kind === 'paragraph') {
      const input = createDocumentInlineMarkupBreakInput({
        state: editorStateRef.current,
        fallback: inlineMarkupBreakTargetRef.current
      })
      if (input) {
        abandonPlannedInputSession()
        progressiveInputRef.current = null
        finishListContinuation(listContinuationRef.current)
        return sourceCommands.applySourceCommandPlan(input)
      }
      return insertText(typedText)
    }

    abandonPlannedInputSession()
    progressiveInputRef.current = null
    finishListContinuation(listContinuationRef.current)
    return sourceCommands.insertText('\\\n')
  }

  function commitComposition(text: string): unknown {
    const selectionAttempt = selectionReplacement.commitComposition(text)
    if (selectionAttempt.handled) return selectionAttempt.result

    const inlineRawInput = handleInlineRawInput(text, 'composition')
    if (inlineRawInput.handled) return inlineRawInput.result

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
    const synchronousText = encodeDocumentLiteralInput(text)
    const result = sourceCommands.commitComposition(synchronousText, {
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
          synchronousText,
          text,
          startsTextBoundaryHistory ? 'finish' : undefined
        )
      }
      return result
    }

    const expectedSource = `${session.expectedSource}${synchronousText}`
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
    void validateAndApplyPlan(session)
  }

  async function validateAndApplyPlan(session: PlannedInputSession): Promise<void> {
    const plan = session.plan
    if (!documentIntelligence || !plan || plan.selectionOffset === undefined) {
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
    const replacementRange = resolvePlannedReplacementRange({
      plan,
      requestedWorkspaceSource: session.requestedWorkspaceSource,
      ownedStartOffset: session.startOffset,
      requestedOwnedSource: session.initialSource,
      currentOwnedSource: session.expectedSource
    })
    if (!replacementRange) {
      abandonPlannedInputSession(session)
      return
    }
    const replacement =
      plan.replacement.slice(0, plan.selectionOffset) +
      tail +
      plan.replacement.slice(plan.selectionOffset)
    const currentReplacementEndOffset =
      replacementRange.startOffset + replacementRange.expectedSource.length
    const currentSource = editorStateRef.current.workspace.files[session.filePath]?.contents
    if (
      currentSource === undefined ||
      currentSource.slice(
        replacementRange.startOffset,
        currentReplacementEndOffset
      ) !== replacementRange.expectedSource
    ) {
      abandonPlannedInputSession(session)
      return
    }
    const candidate = createDocumentSourceEditCandidate({
      workspace: editorStateRef.current.workspace,
      filePath: session.filePath,
      expectedSource: currentSource,
      startOffset: replacementRange.startOffset,
      endOffset: currentReplacementEndOffset,
      replacement
    })
    if (!candidate) {
      abandonPlannedInputSession(session)
      return
    }
    const validationRequestId = ++session.validationRequestId
    const validation = await documentIntelligence.validateWorkspace({
      workspace: candidate.workspace
    }).catch(() => null)
    if (
      sessionRef.current?.id !== session.id ||
      session.validationRequestId !== validationRequestId
    ) return
    if (editorStateRef.current.documentComposition) return
    if (
      !validation?.valid ||
      !sessionMatchesCurrentState(session, editorStateRef.current) ||
      editorStateRef.current.workspace.files[session.filePath]?.contents !== currentSource
    ) {
      abandonPlannedInputSession(session)
      return
    }
    const result = sourceCommands.applyPlannedInput({
      filePath: session.filePath,
      startOffset: replacementRange.startOffset,
      expectedSource: replacementRange.expectedSource,
      replacement,
      selectionOffset: plan.selectionOffset + tail.length,
      expectedCaretOffset:
        session.startOffset + session.expectedSource.length,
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
    const requestedWorkspaceSource =
      state.workspace.files[session.filePath]?.contents ?? ''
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
      void validateAndApplyProgressiveInputPlan(
        session,
        requestId,
        requestedWorkspaceSource,
        plan
      )
    }).catch(() => {
      if (
        progressiveInputRef.current?.id === session.id &&
        session.requestId === requestId
      ) {
        progressiveInputRef.current = null
      }
    })
  }

  async function validateAndApplyProgressiveInputPlan(
    session: ProgressiveInputSession,
    requestId: number,
    requestedWorkspaceSource: string,
    plan: SourceEditPlan
  ): Promise<void> {
    if (!documentIntelligence) {
      progressiveInputRef.current = null
      return
    }
    const inputState = plan.documentInputState
    const selectionOffset = plan.selectionOffset
    if (
      !inputState ||
      selectionOffset === undefined ||
      editorStateRef.current.documentComposition ||
      !progressiveSessionOwnsCurrentState(session, editorStateRef.current)
    ) {
      if (!editorStateRef.current.documentComposition) {
        progressiveInputRef.current = null
      }
      return
    }

    const replacementRange = resolvePlannedReplacementRange({
      plan,
      requestedWorkspaceSource,
      ownedStartOffset: session.startOffset,
      requestedOwnedSource: session.expectedSource,
      currentOwnedSource: session.expectedSource
    })
    if (!replacementRange) {
      progressiveInputRef.current = null
      return
    }
    const requestedEndOffset =
      session.startOffset + session.expectedSource.length
    const expandedRange =
      replacementRange.startOffset !== session.startOffset ||
      replacementRange.endOffset !== requestedEndOffset
    if (
      expandedRange ||
      plan.replacement !== session.expectedSource ||
      selectionOffset !== session.expectedSource.length
    ) {
      const currentReplacementEndOffset =
        replacementRange.startOffset + replacementRange.expectedSource.length
      const currentSource = editorStateRef.current.workspace.files[session.filePath]?.contents
      if (
        currentSource === undefined ||
        currentSource.slice(
          replacementRange.startOffset,
          currentReplacementEndOffset
        ) !== replacementRange.expectedSource
      ) {
        progressiveInputRef.current = null
        return
      }
      const candidate = createDocumentSourceEditCandidate({
        workspace: editorStateRef.current.workspace,
        filePath: session.filePath,
        expectedSource: currentSource,
        startOffset: replacementRange.startOffset,
        endOffset: currentReplacementEndOffset,
        replacement: plan.replacement
      })
      if (!candidate) {
        progressiveInputRef.current = null
        return
      }
      const validation = await documentIntelligence.validateWorkspace({
        workspace: candidate.workspace
      }).catch(() => null)
      if (
        progressiveInputRef.current?.id !== session.id ||
        session.requestId !== requestId
      ) return
      if (editorStateRef.current.documentComposition) return
      if (
        !validation?.valid ||
        !progressiveSessionOwnsCurrentState(session, editorStateRef.current) ||
        editorStateRef.current.workspace.files[session.filePath]?.contents !== currentSource
      ) {
        progressiveInputRef.current = null
        return
      }
      const result = sourceCommands.applyPlannedInput({
        filePath: session.filePath,
        startOffset: replacementRange.startOffset,
        expectedSource: replacementRange.expectedSource,
        replacement: plan.replacement,
        selectionOffset,
        expectedCaretOffset:
          session.startOffset + session.expectedSource.length,
        usePlaceholderAnchor:
          inputState !== 'complete' ||
          !isInlineMarkupProgressiveInput(session.kind)
      })
      if (!isAppliedSourceEdit(result)) {
        progressiveInputRef.current = null
        return
      }
    }

    if (inputState === 'continue') {
      if (!expandedRange) {
        session.expectedSource = plan.replacement
        progressiveInputRef.current = session
      } else {
        progressiveInputRef.current = null
      }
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
        command: session.paragraph
          ? 'finishDocumentParagraphBreak'
          : 'continueList'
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
      const candidate = await validateDocumentSourceCommandCandidate({
        provider: documentIntelligence,
        workspace: editorStateRef.current.workspace,
        filePath: session.filePath,
        expectedSource: request.source,
        plan
      })
      if (!candidate) {
        finishListContinuation(session)
        return
      }
      if (listContinuationRef.current?.id !== session.id) return
      if (editorStateRef.current.documentComposition) return
      const validated = readListContinuationState(session, editorStateRef.current)
      if (!validated) {
        finishListContinuation(session)
        return
      }
      if (
        validated.source !== request.source ||
        validated.startOffset !== request.startOffset ||
        validated.endOffset !== request.endOffset ||
        validated.selection.start !== request.selection.start ||
        validated.selection.end !== request.selection.end
      ) {
        request = validated
        continue
      }
      const result = session.paragraph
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

  function handleInlineRawInput(
    text: string,
    operation: 'typing' | 'composition' | 'paste'
  ): { handled: boolean; result: unknown } {
    const inlineRawTarget = resolveDocumentInlineRawInputTarget({
      state: editorStateRef.current,
      fallback: textInputPlanningTargetRef.current
    })
    if (!inlineRawTarget) return { handled: false, result: null }

    abandonPlannedInputSession()
    progressiveInputRef.current = null
    finishListContinuation(listContinuationRef.current)
    if (canInsertDocumentInlineRawTextDirectly(text)) {
      const result =
        operation === 'composition'
          ? sourceCommands.commitComposition(text)
          : operation === 'paste'
            ? sourceCommands.paste(text)
            : sourceCommands.insertText(text)
      return { handled: true, result }
    }

    if (operation === 'composition') sourceCommands.cancelComposition()
    const draft = createDocumentInlineRawSourceLensDraft({
      state: editorStateRef.current,
      target: inlineRawTarget
    })
    return {
      handled: true,
      result: draft && openInputSourceLens?.(draft, text)
        ? { status: 'source-lens' }
        : null
    }
  }

  return {
    insertText,
    insertBreak,
    pasteText(text) {
      if (!text) return null
      const inlineRawInput = handleInlineRawInput(text, 'paste')
      return inlineRawInput.handled ? inlineRawInput.result : null
    },
    commitComposition,
    noteDocumentTarget(target) {
      const state = editorStateRef.current
      const inlineRaw = inlineRawMarkupForDocumentTarget(target)
      inlineMarkupBreakTargetRef.current =
        captureDocumentInlineMarkupBreakTarget(state, target)
      if (
        target?.kind === 'text' &&
        (target.textInputPlanning || inlineRaw) &&
        target.range.start.offset === target.range.end.offset
      ) {
        textInputPlanningTargetRef.current = {
          filePath: target.range.filePath,
          offset: target.range.start.offset,
          sourceRevision: state.workspace.sourceRevision,
          ...(inlineRaw ? { inlineRaw } : {})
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
    isInlineRawInputActive() {
      return Boolean(resolveDocumentInlineRawInputTarget({
        state: editorStateRef.current,
        fallback: textInputPlanningTargetRef.current
      }))
    },
    isProgressiveInputActive() {
      if (selectionReplacement.isActive()) return true
      const session = progressiveInputRef.current
      if (!session) return false
      if (!progressiveSessionOwnsCurrentState(session, editorStateRef.current)) {
        progressiveInputRef.current = null
        return false
      }
      return true
    },
    deleteProgressiveInputBackward() {
      if (selectionReplacement.deleteBackward()) return true
      const session = progressiveInputRef.current
      if (
        !session ||
        !progressiveSessionOwnsCurrentState(session, editorStateRef.current)
      ) {
        progressiveInputRef.current = null
        return false
      }
      const typedText = removeLastSourceGrapheme(session.typedText)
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
      selectionReplacement.cancel()
      textInputPlanningTargetRef.current = null
      inlineMarkupBreakTargetRef.current = null
      finishListContinuation(listContinuationRef.current)
    }
  }
}
