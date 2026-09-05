import {
  useEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction
} from 'react'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applySourceLensPreviewDraft,
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import {
  createSourceLensDraftEditRange,
  createSourceLensDraftReplacement,
  createUnplannedSourceLensDraftReplacement,
  type SourceLensDraft
} from './model'

type SourceLensEditPlannerProvider = Pick<
  TylinaApi['documentIntelligence'],
  'prepareSourceEdit'
>

export interface SourceLensEditPlanner {
  request(draft: SourceLensDraft): void
  discardPending(): void
}

export function useSourceLensEditPlanner({
  documentIntelligence,
  editorStateRef,
  sourceLensDraftRef,
  setEditorState,
  setSourceLensDraft,
  setSourceLensPendingFinish
}: {
  documentIntelligence: SourceLensEditPlannerProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  sourceLensDraftRef: MutableRefObject<SourceLensDraft | null>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  setSourceLensDraft: Dispatch<SetStateAction<SourceLensDraft | null>>
  setSourceLensPendingFinish: Dispatch<SetStateAction<boolean>>
}): SourceLensEditPlanner {
  const providerRef = useRef(documentIntelligence)
  const plannerActiveRef = useRef(false)
  const activeDraftRef = useRef<SourceLensDraft | null>(null)
  const pendingDraftRef = useRef<SourceLensDraft | null>(null)
  const mountedRef = useRef(true)
  providerRef.current = documentIntelligence

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      pendingDraftRef.current = null
    }
  }, [])

  function discardPending(): void {
    pendingDraftRef.current = null
  }

  function request(draft: SourceLensDraft): void {
    if (
      isSameSourceLensEditPlanDraft(activeDraftRef.current, draft) ||
      isSameSourceLensEditPlanDraft(pendingDraftRef.current, draft)
    ) {
      return
    }

    pendingDraftRef.current = draft
    if (plannerActiveRef.current) return
    plannerActiveRef.current = true
    void runNext()
  }

  async function runNext(): Promise<void> {
    const planningDraft = pendingDraftRef.current
    pendingDraftRef.current = null
    if (!planningDraft) {
      plannerActiveRef.current = false
      return
    }

    activeDraftRef.current = planningDraft
    try {
      const sourceState = editorStateRef.current
      const provider = providerRef.current
      if (
        !provider ||
        sourceState.workspace.sourceRevision !== planningDraft.sourceRevision
      ) {
        throw new Error('Source Lens edit planning is unavailable')
      }
      const sourceEditPlan = await provider.prepareSourceEdit({
        workspace: createWorkspaceProviderInput(sourceState.workspace),
        filePath: planningDraft.range.filePath,
        startOffset: planningDraft.range.start.offset,
        endOffset: planningDraft.range.end.offset,
        replacement: createUnplannedSourceLensDraftReplacement(planningDraft)
      })
      applyPlanIfCurrent(planningDraft, sourceEditPlan)
    } catch {
      markPlanningFailureIfCurrent(planningDraft)
    } finally {
      activeDraftRef.current = null
      if (pendingDraftRef.current) {
        void runNext()
      } else {
        plannerActiveRef.current = false
      }
    }
  }

  function applyPlanIfCurrent(
    planningDraft: SourceLensDraft,
    sourceEditPlan: NonNullable<SourceLensDraft['sourceEditPlan']>
  ): void {
    const activeDraft = sourceLensDraftRef.current
    const sourceState = editorStateRef.current
    const source = sourceState.workspace.files[planningDraft.range.filePath]?.contents
    if (
      !mountedRef.current ||
      !isSameSourceLensEditPlanDraft(activeDraft, planningDraft) ||
      sourceState.workspace.sourceRevision !== planningDraft.sourceRevision ||
      source === undefined
    ) {
      return
    }
    const plannedDraft: SourceLensDraft = {
      ...activeDraft,
      sourceEditPlan,
      planningFailure: undefined
    }
    const editRange = createSourceLensDraftEditRange({
      draft: plannedDraft,
      source
    })
    if (!editRange) {
      markPlanningFailureIfCurrent(planningDraft)
      return
    }

    sourceLensDraftRef.current = plannedDraft
    setSourceLensDraft(plannedDraft)
    setEditorState((currentState) => {
      if (currentState.workspace.sourceRevision !== plannedDraft.sourceRevision) {
        return currentState
      }
      return applySourceLensPreviewDraft(currentState, {
        sessionId: requireSourceLensSessionId(plannedDraft),
        range: plannedDraft.range,
        editRange,
        replacement: createSourceLensDraftReplacement(plannedDraft),
        retainedSelectionRange: plannedDraft.ownerRange
      })
    })
  }

  function markPlanningFailureIfCurrent(planningDraft: SourceLensDraft): void {
    const activeDraft = sourceLensDraftRef.current
    if (
      !mountedRef.current ||
      !isSameSourceLensEditPlanDraft(activeDraft, planningDraft)
    ) {
      return
    }
    const failedDraft: SourceLensDraft = {
      ...activeDraft,
      sourceEditPlan: undefined,
      planningFailure: true
    }
    sourceLensDraftRef.current = failedDraft
    setSourceLensDraft(failedDraft)
    setSourceLensPendingFinish(false)
  }

  return { request, discardPending }
}

function isSameSourceLensEditPlanDraft(
  left: SourceLensDraft | null,
  right: SourceLensDraft
): left is SourceLensDraft {
  return Boolean(
    left &&
    left.sessionId === right.sessionId &&
    left.languageVersion === right.languageVersion
  )
}

function requireSourceLensSessionId(draft: SourceLensDraft): number {
  if (draft.sessionId === undefined) {
    throw new Error('Active Source Lens draft has no session identity')
  }
  return draft.sessionId
}
