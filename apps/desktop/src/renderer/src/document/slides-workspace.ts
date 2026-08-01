import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  SlideDeckInspection,
  SlideEditAction,
  SlideInsertionKind
} from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import { createWorkspaceProviderInput, type EditorState } from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import { validateDocumentSourceCommandCandidate } from '../editor/source-repository/document-source-candidate'
import {
  useSlidesModeController,
  type SlidesModeController
} from './slides-mode'

export interface SlidesWorkspaceModel {
  navigation: SlidesModeController<EditorState['preview']['svgPages'][number]>
  inspection: SlideDeckInspection | null
  stage: 'idle' | 'loading' | 'ready' | 'error'
  issue: string | null
  busy: boolean
  actions?: SlidesWorkspaceActions
}

export interface SlidesWorkspaceActions {
  insert(kind: SlideInsertionKind, afterLogicalSlideIndex: number | null): void
  duplicate(logicalSlideIndex: number): void
  delete(logicalSlideIndex: number): void
  move(
    logicalSlideIndex: number,
    targetLogicalSlideIndex: number,
    position: 'before' | 'after'
  ): void
  setSpeakerNote(pageIndex: number, source: string): Promise<boolean>
}

export function useSlidesWorkspace({
  enabled,
  documentIntelligence,
  feedbackPageIndex,
  sourceCommands,
  state
}: {
  enabled: boolean
  documentIntelligence: Pick<
    TylinaApi['documentIntelligence'],
    'inspectSlideDeck' | 'prepareSlideEdit' | 'validateWorkspace'
  > | undefined
  feedbackPageIndex: number | null
  sourceCommands: DocumentSourceCommands | null
  state: EditorState
}): SlidesWorkspaceModel {
  const navigation = useSlidesModeController({
    enabled: enabled && state.preview.kind === 'typst',
    pages: state.preview.svgPages,
    feedbackPageIndex
  })
  const [inspection, setInspection] = useState<SlideDeckInspection | null>(null)
  const [stage, setStage] = useState<SlidesWorkspaceModel['stage']>('idle')
  const [issue, setIssue] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const requestRef = useRef(0)
  const actionRequestRef = useRef(0)
  const actionBusyRef = useRef(false)
  const stateRef = useRef(state)
  stateRef.current = state
  const documentIdentity = `${state.workspace.rootPath}\u0000${state.workspace.mainFilePath}`
  const successfulRevision = state.preview.snapshot.sourceRevision
  const canInspect = enabled && Boolean(documentIntelligence) &&
    state.preview.kind === 'typst' && Boolean(state.workspace.mainFilePath) &&
    successfulRevision === state.workspace.sourceRevision &&
    state.compileStatus !== 'failed'
  const workspace = useMemo(
    () => canInspect ? createWorkspaceProviderInput(state.workspace) : null,
    [canInspect, state]
  )

  useEffect(() => {
    requestRef.current += 1
    setInspection(null)
    setIssue(null)
    setStage(enabled ? 'loading' : 'idle')
    actionRequestRef.current += 1
    actionBusyRef.current = false
    setBusy(false)
  }, [documentIdentity, enabled])

  useEffect(() => {
    if (!canInspect || !documentIntelligence || !workspace) return
    const requestId = ++requestRef.current
    setStage('loading')
    setIssue(null)
    void documentIntelligence.inspectSlideDeck({
      workspace,
      filePath: state.workspace.mainFilePath
    }).then((nextInspection) => {
      if (requestRef.current !== requestId) return
      setInspection(nextInspection)
      setStage('ready')
    }).catch((error) => {
      if (requestRef.current !== requestId) return
      setIssue(error instanceof Error ? error.message : String(error))
      setStage('error')
    })
  }, [
    canInspect,
    documentIntelligence,
    state.workspace.mainFilePath,
    successfulRevision,
    workspace
  ])

  const applyAction = useCallback(async (action: SlideEditAction): Promise<boolean> => {
    if (!documentIntelligence || !sourceCommands || actionBusyRef.current) return false
    const captured = stateRef.current
    const filePath = captured.workspace.mainFilePath
    const source = captured.workspace.files[filePath]?.contents
    if (!filePath || source === undefined) return false
    const sourceRevision = captured.workspace.sourceRevision
    const capturedWorkspace = createWorkspaceProviderInput(captured.workspace)
    const actionRequest = ++actionRequestRef.current
    actionBusyRef.current = true
    setBusy(true)
    setIssue(null)
    try {
      const plan = await documentIntelligence.prepareSlideEdit({
        workspace: capturedWorkspace,
        filePath,
        action
      })
      if (!plan) return false
      const candidate = await validateDocumentSourceCommandCandidate({
        provider: documentIntelligence,
        workspace: capturedWorkspace,
        filePath,
        expectedSource: source,
        plan
      })
      if (!candidate) {
        setIssue('The slide edit did not compile, so the document was left unchanged.')
        return false
      }
      const latest = stateRef.current
      if (
        latest.workspace.sourceRevision !== sourceRevision ||
        latest.workspace.mainFilePath !== filePath ||
        latest.workspace.files[filePath]?.contents !== source
      ) return false
      const result = sourceCommands.applySourceCommandPlanAtCapturedRange({
        filePath,
        expectedSource: source,
        expectedRevision: sourceRevision,
        plan,
        usePlaceholderAnchor: true
      })
      return result?.status === 'applied'
    } catch (error) {
      setIssue(error instanceof Error ? error.message : String(error))
      return false
    } finally {
      if (actionRequestRef.current === actionRequest) {
        actionBusyRef.current = false
        setBusy(false)
      }
    }
  }, [documentIntelligence, sourceCommands])
  const actions = useMemo<SlidesWorkspaceActions | undefined>(() => {
    if (!documentIntelligence || !sourceCommands || inspection?.kind === 'generic') {
      return undefined
    }
    return {
      insert: (kind, afterLogicalSlideIndex) => {
        void applyAction({ kind: 'insert', insertionKind: kind, afterLogicalSlideIndex })
      },
      duplicate: (logicalSlideIndex) => {
        void applyAction({ kind: 'duplicate', logicalSlideIndex })
      },
      delete: (logicalSlideIndex) => {
        void applyAction({ kind: 'delete', logicalSlideIndex })
      },
      move: (logicalSlideIndex, targetLogicalSlideIndex, position) => {
        void applyAction({
          kind: 'move',
          logicalSlideIndex,
          targetLogicalSlideIndex,
          position
        })
      },
      setSpeakerNote: (pageIndex, source) => applyAction({
        kind: 'setSpeakerNote',
        pageIndex,
        source
      })
    }
  }, [applyAction, documentIntelligence, inspection?.kind, sourceCommands])

  return { navigation, inspection, stage, issue, busy, ...(actions ? { actions } : {}) }
}
