import { useRef, type MutableRefObject } from 'react'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorState } from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import type { SourceLensDraft } from '../source-lens/model'
import {
  canInsertDocumentInlineRawTextDirectly,
  createDocumentInlineRawSourceLensDraft,
  resolveDocumentInlineRawSelectionTarget
} from './document-inline-raw-input'
import {
  appendDocumentSelectionReplacementText,
  createDocumentSelectionReplacementCandidateWorkspace,
  createDocumentSelectionReplacementSession,
  deleteDocumentSelectionReplacementCharacter,
  documentSelectionReplacementOwnsComposition,
  type DocumentSelectionReplacementSession
} from './document-selection-replacement'
import {
  measureDocumentInteractionPromise
} from './document-interaction-performance'
import type { TextInputPlanningTarget } from './document-planned-input-model'

type SelectionReplacementProvider = Pick<
  TylinaApi['documentIntelligence'],
  'validateWorkspace'
>

export interface DocumentSelectionReplacementAttempt {
  handled: boolean
  result: unknown
}

export interface DocumentSelectionReplacementController {
  insertText(text: string): DocumentSelectionReplacementAttempt
  commitComposition(text: string): DocumentSelectionReplacementAttempt
  isActive(): boolean
  deleteBackward(): boolean
  cancel(): void
}

export function useDocumentSelectionReplacement({
  documentIntelligence,
  editorStateRef,
  inlineRawFallbackRef,
  sourceCommands,
  openInputSourceLens,
  nextSessionId,
  beforeStart
}: {
  documentIntelligence: SelectionReplacementProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  inlineRawFallbackRef: MutableRefObject<TextInputPlanningTarget | null>
  sourceCommands: DocumentSourceCommands
  openInputSourceLens?(draft: SourceLensDraft, text: string): boolean
  nextSessionId(): number
  beforeStart(): void
}): DocumentSelectionReplacementController {
  const sessionRef = useRef<DocumentSelectionReplacementSession | null>(null)

  function insertText(text: string): DocumentSelectionReplacementAttempt {
    const activeSession = readActiveSession()
    if (activeSession) {
      appendDocumentSelectionReplacementText(activeSession, text)
      if (
        activeSession.inputKind === 'inline-raw' &&
        !canInsertDocumentInlineRawTextDirectly(activeSession.typedText)
      ) {
        sessionRef.current = null
        sourceCommands.cancelComposition()
        return {
          handled: true,
          result: openInputSourceLens?.(
            activeSession.lensDraft,
            activeSession.typedText
          )
            ? { status: 'source-lens' }
            : null
        }
      }
      sourceCommands.updateComposition(activeSession.synchronousText)
      requestValidation(activeSession)
      return {
        handled: true,
        result: { status: 'pending-selection-replacement' }
      }
    }
    return start(text, false)
  }

  function commitComposition(text: string): DocumentSelectionReplacementAttempt {
    return start(text, Boolean(editorStateRef.current.documentComposition))
  }

  function start(
    text: string,
    reuseComposition: boolean
  ): DocumentSelectionReplacementAttempt {
    const state = editorStateRef.current
    const selectedRange =
      state.documentComposition?.sourceRange ?? state.selectedSourceRange
    if (
      !text ||
      !selectedRange ||
      selectedRange.start.offset === selectedRange.end.offset
    ) {
      return { handled: false, result: null }
    }

    const inlineRawTarget = resolveDocumentInlineRawSelectionTarget({
      state,
      fallback: inlineRawFallbackRef.current
    })
    const inlineRawLensDraft = inlineRawTarget
      ? createDocumentInlineRawSourceLensDraft({
          state,
          target: inlineRawTarget
        })
      : null
    const session = createDocumentSelectionReplacementSession({
      id: nextSessionId(),
      state,
      text,
      ...(inlineRawTarget ? { inputKind: 'inline-raw' as const } : {}),
      ...(inlineRawLensDraft ? { lensDraft: inlineRawLensDraft } : {})
    })
    if (!session) {
      if (reuseComposition) sourceCommands.cancelComposition()
      return { handled: true, result: null }
    }

    beforeStart()
    if (
      session.inputKind === 'inline-raw' &&
      !canInsertDocumentInlineRawTextDirectly(text)
    ) {
      if (reuseComposition) sourceCommands.cancelComposition()
      return {
        handled: true,
        result: openInputSourceLens?.(session.lensDraft, text)
          ? { status: 'source-lens' }
          : null
      }
    }
    if (!documentIntelligence) {
      if (reuseComposition) sourceCommands.cancelComposition()
      return {
        handled: true,
        result: openInputSourceLens?.(session.lensDraft, text)
          ? { status: 'source-lens' }
          : null
      }
    }
    if (!reuseComposition && !sourceCommands.beginComposition()) {
      return { handled: true, result: null }
    }

    sessionRef.current = session
    sourceCommands.updateComposition(session.synchronousText)
    if (!documentSelectionReplacementOwnsComposition(
      session,
      editorStateRef.current
    )) {
      sessionRef.current = null
      sourceCommands.cancelComposition()
      return { handled: true, result: null }
    }
    requestValidation(session)
    return {
      handled: true,
      result: { status: 'pending-selection-replacement' }
    }
  }

  function requestValidation(
    session: DocumentSelectionReplacementSession
  ): void {
    if (
      !documentIntelligence ||
      sessionRef.current?.id !== session.id
    ) {
      return
    }
    const requestId = ++session.requestId
    void measureDocumentInteractionPromise(
      window.__tylinaDocumentInteractionPerformanceObserver,
      'selection-replacement-safety-query',
      () => documentIntelligence.validateWorkspace({
        workspace: createDocumentSelectionReplacementCandidateWorkspace(session)
      })
    ).then((validation) => {
      if (
        sessionRef.current?.id !== session.id ||
        session.requestId !== requestId
      ) {
        return
      }
      if (!documentSelectionReplacementOwnsComposition(
        session,
        editorStateRef.current
      )) {
        sessionRef.current = null
        return
      }
      sessionRef.current = null
      if (validation.valid) {
        sourceCommands.commitComposition(session.synchronousText, {
          continueTyping: true
        })
        return
      }
      sourceCommands.cancelComposition()
      openInputSourceLens?.(session.lensDraft, session.typedText)
    }).catch(() => {
      if (
        sessionRef.current?.id !== session.id ||
        session.requestId !== requestId
      ) {
        return
      }
      sessionRef.current = null
      sourceCommands.cancelComposition()
      openInputSourceLens?.(session.lensDraft, session.typedText)
    })
  }

  function readActiveSession(): DocumentSelectionReplacementSession | null {
    const session = sessionRef.current
    if (!session) return null
    if (!documentSelectionReplacementOwnsComposition(
      session,
      editorStateRef.current
    )) {
      sessionRef.current = null
      return null
    }
    return session
  }

  return {
    insertText,
    commitComposition,
    isActive() {
      return Boolean(readActiveSession())
    },
    deleteBackward() {
      const session = readActiveSession()
      if (!session) return false
      deleteDocumentSelectionReplacementCharacter(session)
      if (!session.typedText) {
        sessionRef.current = null
        sourceCommands.cancelComposition()
        return true
      }
      sourceCommands.updateComposition(session.synchronousText)
      requestValidation(session)
      return true
    },
    cancel() {
      if (!sessionRef.current) return
      sessionRef.current = null
      sourceCommands.cancelComposition()
    }
  }
}
