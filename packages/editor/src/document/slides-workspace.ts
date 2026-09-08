import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  SlideConstructorInsertion,
  SlideDeckInspection,
  SlideEditAction,
  SlideInsertionKind,
  SourceRange
} from '@tylina/document-intelligence'

import {
  SLIDE_CONSTRUCTOR_DISCOVERY_TIMEOUT_MS,
  type TylinaApi
} from '@tylina/editor-host/document-intelligence'
import {
  createEditorCompileWorkspace,
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import { validateDocumentSourceCommandCandidate } from '../editor/source-repository/document-source-candidate'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import { resolveSlideActionPageFocus } from './slides-action-navigation'
import { requestSlideConstructorCandidates } from './slides-constructor-discovery'
import { isSingleSubslideAddition } from './slides-animation'
import { useSlidesThumbnailPages } from './use-slides-thumbnail-pages'
import {
  useSlidesModeController,
  type SlidesModeController,
  type SlidesModePageFocusRequest
} from './slides-mode'

export const slidesInspectionEditDebounceMs = 420
export const slidesConstructorDiscoveryTimeoutMs =
  SLIDE_CONSTRUCTOR_DISCOVERY_TIMEOUT_MS

interface SlideConstructorCacheEntry {
  items: SlideConstructorInsertion[]
}

interface PendingSlideConstructorRequest {
  token: symbol
}

interface StructuralPageFocus {
  key: string
  pageIndex: number
  sourceRevision: number
  selectionStartOffset: number
  selectionEndOffset: number
}

export interface SlidesWorkspaceModel {
  navigation: SlidesModeController<EditorState['preview']['svgPages'][number]>
  inspection: SlideDeckInspection | null
  stage: 'idle' | 'loading' | 'ready' | 'error'
  issue: string | null
  busy: boolean
  constructors: {
    stage: 'idle' | 'loading' | 'ready' | 'error'
    items: SlideConstructorInsertion[]
    afterLogicalSlideIndex: number | null | undefined
  }
  thumbnails: ReturnType<typeof useSlidesThumbnailPages>
  focusSourceEntry?(pageIndex: number, range: SourceRange): void
  actions?: SlidesWorkspaceActions
}

export interface SlidesWorkspaceActions {
  discoverConstructors(afterLogicalSlideIndex: number | null): void
  copySource(logicalSlideIndex: number): string | null
  insert(kind: SlideInsertionKind, afterLogicalSlideIndex: number | null): void
  insertConstructor(
    constructor: SlideConstructorInsertion,
    afterLogicalSlideIndex: number | null
  ): void
  addSubslide(logicalSlideIndex: number): void
  duplicate(logicalSlideIndex: number, focusPageIndex?: number): void
  delete(logicalSlideIndex: number): void
  move(
    logicalSlideIndex: number,
    targetLogicalSlideIndex: number,
    position: 'before' | 'after',
    focusPageIndex?: number
  ): void
  setSpeakerNote(pageIndex: number, source: string): Promise<boolean>
}

export function useSlidesWorkspace({
  enabled,
  navigationEnabled = enabled,
  documentIntelligence,
  externalEditPageFocus = null,
  feedbackPageIndex,
  languageServiceSession,
  sourceCommands,
  state
}: {
  enabled: boolean
  navigationEnabled?: boolean
  documentIntelligence: Pick<
    TylinaApi['documentIntelligence'],
    | 'discoverSlideConstructors'
    | 'inspectSlideDeck'
    | 'prepareSlideEdit'
    | 'validateWorkspace'
  > | undefined
  externalEditPageFocus?: SlidesModePageFocusRequest | null
  feedbackPageIndex: number | null
  languageServiceSession: SourceEditorLanguageServiceSession | null
  sourceCommands: DocumentSourceCommands | null
  state: EditorState
}): SlidesWorkspaceModel {
  const successfulRevision = state.preview.snapshot.sourceRevision
  const activeCompileRevision = createEditorCompileWorkspace(state).sourceRevision
  const canonicalRevision = state.workspace.sourceRevision
  const [structuralPageFocus, setStructuralPageFocus] =
    useState<StructuralPageFocus | null>(null)
  const selectedRange = state.selectedSourceRange
  const structuralFocusOwnsFeedback = Boolean(
    structuralPageFocus &&
    canonicalRevision === structuralPageFocus.sourceRevision &&
    selectedRange?.filePath === state.workspace.mainFilePath &&
    selectedRange.start.offset === structuralPageFocus.selectionStartOffset &&
    selectedRange.end.offset === structuralPageFocus.selectionEndOffset
  )
  const structuralFocusPreviewReady = Boolean(
    structuralPageFocus &&
    (
      successfulRevision === structuralPageFocus.sourceRevision ||
      (
        state.documentAnchor &&
        successfulRevision === structuralPageFocus.sourceRevision + 1
      )
    )
  )
  const navigation = useSlidesModeController({
    enabled: navigationEnabled && state.preview.kind === 'typst',
    pages: state.preview.svgPages,
    feedbackPageIndex: structuralFocusOwnsFeedback ? null : feedbackPageIndex,
    pageFocusRequest:
      (navigationEnabled ? externalEditPageFocus : null) ?? (
        structuralPageFocus && structuralFocusPreviewReady
          ? structuralPageFocus
          : null
      )
  })
  const [inspection, setInspection] = useState<SlideDeckInspection | null>(null)
  const [stage, setStage] = useState<SlidesWorkspaceModel['stage']>('idle')
  const [issue, setIssue] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [constructors, setConstructors] = useState<SlidesWorkspaceModel['constructors']>({
    stage: 'idle',
    items: [],
    afterLogicalSlideIndex: undefined
  })
  const [structuralThumbnailRefreshAfterRevision, setStructuralThumbnailRefreshAfterRevision] =
    useState<number | null>(null)
  const requestRef = useRef(0)
  const constructorGenerationRef = useRef(0)
  const constructorCacheRef = useRef(new Map<string, SlideConstructorCacheEntry>())
  const pendingConstructorRequestsRef = useRef(
    new Map<string, PendingSlideConstructorRequest>()
  )
  const actionRequestRef = useRef(0)
  const actionBusyRef = useRef(false)
  const constructorPreanalysisKeyRef = useRef<string | null>(null)
  const stateRef = useRef(state)
  const inspectionRef = useRef<SlideDeckInspection | null>(null)
  const inspectionRevisionRef = useRef<number | null>(null)
  const navigationPageIndexRef = useRef<number | undefined>(undefined)
  const sourceEntryFocusRequestRef = useRef(0)
  stateRef.current = state
  inspectionRef.current = inspection
  navigationPageIndexRef.current = navigation.currentPage?.pageIndex
  const documentIdentity = `${state.workspace.rootPath}\u0000${state.workspace.mainFilePath}`
  const canInspect = enabled && Boolean(documentIntelligence) &&
    state.preview.kind === 'typst' && Boolean(state.workspace.mainFilePath) &&
    successfulRevision === activeCompileRevision &&
    state.compileStatus !== 'failed'
  const thumbnails = useSlidesThumbnailPages({
    enabled: enabled && state.preview.kind === 'typst',
    pageInfos: navigation.pages,
    state,
    structuralRefreshAfterRevision: structuralThumbnailRefreshAfterRevision
  })
  useEffect(() => {
    requestRef.current += 1
    setInspection(null)
    inspectionRevisionRef.current = null
    setIssue(null)
    setStage(enabled ? 'loading' : 'idle')
    actionRequestRef.current += 1
    actionBusyRef.current = false
    setBusy(false)
    constructorGenerationRef.current += 1
    constructorCacheRef.current.clear()
    pendingConstructorRequestsRef.current.clear()
    setConstructors({ stage: 'idle', items: [], afterLogicalSlideIndex: undefined })
    constructorPreanalysisKeyRef.current = null
    setStructuralThumbnailRefreshAfterRevision(null)
    setStructuralPageFocus(null)
  }, [documentIdentity, enabled])

  useEffect(() => {
    constructorGenerationRef.current += 1
    constructorCacheRef.current.clear()
    pendingConstructorRequestsRef.current.clear()
    setConstructors({ stage: 'idle', items: [], afterLogicalSlideIndex: undefined })
  }, [documentIdentity, state.workspace.sourceRevision])

  useEffect(() => {
    const hasCanonicalInspection = Boolean(
      inspectionRef.current && inspectionRevisionRef.current === canonicalRevision
    )
    if (hasCanonicalInspection) return
    const requestId = ++requestRef.current
    if (!canInspect || !documentIntelligence) {
      if (enabled && inspectionRef.current) {
        setStage('loading')
      }
      return
    }
    inspectionRevisionRef.current = null
    setStage('loading')
    setIssue(null)
    const delay = inspectionRef.current ? slidesInspectionEditDebounceMs : 0
    const timer = window.setTimeout(() => {
      const workspace = createWorkspaceProviderInput(state.workspace)
      void documentIntelligence.inspectSlideDeck({
        workspace,
        filePath: state.workspace.mainFilePath
      }).then((nextInspection) => {
        if (requestRef.current !== requestId) return
        setInspection(nextInspection)
        inspectionRevisionRef.current = canonicalRevision
        setStage('ready')
      }).catch((error) => {
        if (requestRef.current !== requestId) return
        setIssue(error instanceof Error ? error.message : String(error))
        setStage('error')
      })
    }, delay)
    return () => window.clearTimeout(timer)
  }, [
    canInspect,
    canonicalRevision,
    documentIntelligence,
    enabled,
    state.workspace.mainFilePath,
    state.workspace,
  ])

  const focusSourceEntry = useCallback((pageIndex: number, range: SourceRange): void => {
    const captured = stateRef.current
    if (
      range.filePath !== captured.workspace.mainFilePath ||
      inspectionRevisionRef.current !== captured.workspace.sourceRevision
    ) return
    sourceEntryFocusRequestRef.current += 1
    setStructuralPageFocus({
      key: [
        range.filePath,
        captured.workspace.sourceRevision,
        'entry',
        sourceEntryFocusRequestRef.current
      ].join(':'),
      pageIndex,
      sourceRevision: captured.workspace.sourceRevision,
      selectionStartOffset: range.start.offset,
      selectionEndOffset: range.end.offset
    })
  }, [])

  const applyAction = useCallback(async (
    action: SlideEditAction,
    focusPageIndex?: number
  ): Promise<boolean> => {
    if (!documentIntelligence || !sourceCommands || actionBusyRef.current) return false
    const captured = stateRef.current
    const filePath = captured.workspace.mainFilePath
    const source = captured.workspace.files[filePath]?.contents
    if (!filePath || source === undefined) return false
    const sourceRevision = captured.workspace.sourceRevision
    const capturedWorkspace = createWorkspaceProviderInput(captured.workspace)
    const beforeInspection = inspectionRevisionRef.current === sourceRevision
      ? inspectionRef.current
      : null
    const currentPageIndex = focusPageIndex ?? navigationPageIndexRef.current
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
      const needsCandidateInspection = isStructuralSlideAction(action)
      const candidateInspection = needsCandidateInspection && beforeInspection
        ? await documentIntelligence.inspectSlideDeck({
            workspace: candidate.workspace,
            filePath
          }).catch(() => null)
        : null
      if (action.kind === 'insertSubslide') {
        if (!candidateInspection || !beforeInspection || !isSingleSubslideAddition({
          before: beforeInspection,
          after: candidateInspection,
          logicalSlideIndex: action.logicalSlideIndex
        })) {
          setIssue(
            'The animation edit did not add exactly one subslide, so the document was left unchanged.'
          )
          return false
        }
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
        usePlaceholderAnchor: true,
        ...(candidateInspection
          ? { expectedAnchorPageCount: candidateInspection.pages.length }
          : {})
      })
      const applied = result?.status === 'applied'
      if (applied && isStructuralSlideAction(action)) {
        setStructuralThumbnailRefreshAfterRevision(sourceRevision)
      }
      if (applied && beforeInspection && candidateInspection) {
        const focus = resolveSlideActionPageFocus({
          action,
          before: beforeInspection,
          after: candidateInspection,
          currentPageIndex
        })
        const resultRevision = 'snapshot' in result
          ? result.snapshot.sourceRevision
          : sourceRevision + 1
        if (focus) {
          setStructuralPageFocus({
            key: `${filePath}:${resultRevision}:${actionRequest}`,
            pageIndex: focus.pageIndex,
            sourceRevision: resultRevision,
            selectionStartOffset: plan.selectionStartOffset,
            selectionEndOffset: plan.selectionEndOffset
          })
        }
      }
      return applied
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

  const discoverConstructors = useCallback((afterLogicalSlideIndex: number | null): void => {
    if (!documentIntelligence || !languageServiceSession || inspection?.kind === 'generic') {
      return
    }
    const captured = stateRef.current
    const filePath = captured.workspace.mainFilePath
    const source = captured.workspace.files[filePath]?.contents
    if (!filePath || source === undefined || captured.compileStatus === 'failed') return
    const sourceRevision = captured.workspace.sourceRevision
    if (
      captured.preview.snapshot.sourceRevision !==
      createEditorCompileWorkspace(captured).sourceRevision
    ) return
    const cacheKey = `${documentIdentity}\u0000${sourceRevision}\u0000${afterLogicalSlideIndex ?? -1}`
    const cached = constructorCacheRef.current.get(cacheKey)
    if (cached) {
      setConstructors({
        stage: 'ready',
        items: cached.items,
        afterLogicalSlideIndex
      })
      return
    }
    const pending = pendingConstructorRequestsRef.current.get(cacheKey)
    if (pending) {
      setConstructors({
        stage: 'loading',
        items: [],
        afterLogicalSlideIndex
      })
      return
    }
    const generation = constructorGenerationRef.current
    const request: PendingSlideConstructorRequest = { token: Symbol(cacheKey) }
    pendingConstructorRequestsRef.current.set(cacheKey, request)
    const capturedWorkspace = createWorkspaceProviderInput(captured.workspace)
    setConstructors({ stage: 'loading', items: [], afterLogicalSlideIndex })
    const isCurrentRequest = (): boolean =>
      constructorGenerationRef.current === generation &&
      pendingConstructorRequestsRef.current.get(cacheKey)?.token === request.token
    const discovery = requestSlideConstructorCandidates({
      session: languageServiceSession,
      workspace: capturedWorkspace
    }).then((candidates) => {
      if (!isCurrentRequest()) return null
      return documentIntelligence.discoverSlideConstructors({
        workspace: capturedWorkspace,
        filePath,
        candidates,
        afterLogicalSlideIndex
      })
    })
    void withSlidesConstructorDiscoveryTimeout(discovery).then((result) => {
      if (!result || !isCurrentRequest()) return
      const latest = stateRef.current
      if (
        latest.workspace.sourceRevision !== sourceRevision ||
        latest.workspace.mainFilePath !== filePath ||
        latest.workspace.files[filePath]?.contents !== source
      ) return
      const entry: SlideConstructorCacheEntry = {
        items: result
      }
      constructorCacheRef.current.set(cacheKey, entry)
      setConstructors((current) => current.afterLogicalSlideIndex === afterLogicalSlideIndex
        ? {
            stage: 'ready',
            items: entry.items,
            afterLogicalSlideIndex
          }
        : current)
    }).catch(() => {
      if (!isCurrentRequest()) return
      setConstructors((current) => current.afterLogicalSlideIndex === afterLogicalSlideIndex
        ? {
            stage: 'error',
            items: [],
            afterLogicalSlideIndex
          }
        : current)
    }).finally(() => {
      if (pendingConstructorRequestsRef.current.get(cacheKey)?.token === request.token) {
        pendingConstructorRequestsRef.current.delete(cacheKey)
      }
    })
  }, [documentIdentity, documentIntelligence, inspection?.kind, languageServiceSession])

  useEffect(() => {
    if (
      !enabled ||
      stage !== 'ready' ||
      !inspection ||
      inspection.kind === 'generic' ||
      !languageServiceSession
    ) return
    const preanalysisKey = documentIdentity
    if (constructorPreanalysisKeyRef.current === preanalysisKey) return
    constructorPreanalysisKeyRef.current = preanalysisKey
    const afterLogicalSlideIndex = inspection.logicalSlides[
      inspection.logicalSlides.length - 1
    ]?.logicalSlideIndex ?? null
    discoverConstructors(afterLogicalSlideIndex)
  }, [
    discoverConstructors,
    documentIdentity,
    enabled,
    inspection,
    languageServiceSession,
    stage,
  ])
  const actions = useMemo<SlidesWorkspaceActions | undefined>(() => {
    if (!documentIntelligence || !sourceCommands || inspection?.kind === 'generic') {
      return undefined
    }
    return {
      discoverConstructors,
      copySource: (logicalSlideIndex) => {
        const captured = stateRef.current
        const filePath = captured.workspace.mainFilePath
        const source = captured.workspace.files[filePath]?.contents
        const currentInspection = inspectionRef.current
        if (
          !filePath || source === undefined || !currentInspection ||
          inspectionRevisionRef.current !== captured.workspace.sourceRevision
        ) return null
        const range = currentInspection.logicalSlides[logicalSlideIndex]?.range
        if (
          !range || range.filePath !== filePath || range.start.offset < 0 ||
          range.end.offset < range.start.offset || range.end.offset > source.length
        ) return null
        return source.slice(range.start.offset, range.end.offset)
      },
      insert: (kind, afterLogicalSlideIndex) => {
        void applyAction({ kind: 'insert', insertionKind: kind, afterLogicalSlideIndex })
      },
      insertConstructor: (constructor, afterLogicalSlideIndex) => {
        void applyAction({
          kind: 'insertConstructor',
          constructor,
          afterLogicalSlideIndex
        })
      },
      addSubslide: (logicalSlideIndex) => {
        void applyAction({ kind: 'insertSubslide', logicalSlideIndex })
      },
      duplicate: (logicalSlideIndex, focusPageIndex) => {
        void applyAction({ kind: 'duplicate', logicalSlideIndex }, focusPageIndex)
      },
      delete: (logicalSlideIndex) => {
        void applyAction({ kind: 'delete', logicalSlideIndex })
      },
      move: (
        logicalSlideIndex,
        targetLogicalSlideIndex,
        position,
        focusPageIndex
      ) => {
        void applyAction({
          kind: 'move',
          logicalSlideIndex,
          targetLogicalSlideIndex,
          position
        }, focusPageIndex)
      },
      setSpeakerNote: (pageIndex, source) => applyAction({
        kind: 'setSpeakerNote',
        pageIndex,
        source
      })
    }
  }, [applyAction, discoverConstructors, documentIntelligence, inspection?.kind, sourceCommands])

  return {
    navigation,
    inspection,
    stage,
    issue,
    busy,
    constructors,
    thumbnails,
    focusSourceEntry,
    ...(actions ? { actions } : {})
  }
}

function isStructuralSlideAction(action: SlideEditAction): boolean {
  return action.kind !== 'setSpeakerNote'
}

function withSlidesConstructorDiscoveryTimeout<T>(promise: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      reject(new Error('Slide constructor discovery timed out'))
    }, slidesConstructorDiscoveryTimeoutMs)
    promise.then(resolve, reject).finally(() => window.clearTimeout(timeout))
  })
}
