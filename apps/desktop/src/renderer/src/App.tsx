import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  ClipboardEvent as ReactClipboardEvent,
  CompositionEvent as ReactCompositionEvent,
  CSSProperties as ReactCSSProperties,
  FormEvent as ReactFormEvent,
  JSX,
  KeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent
} from 'react'
import {
  IconColumns2,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand
} from '@tabler/icons-react'

import {
  resolveSourceRangeForHit as resolveHitWithProvider,
  type SourceRange
} from '@tylina/document-intelligence'

import type { IncrementalSvgFrame } from '../../shared/document-intelligence'
import {
  normalizeWhitespaceHintDisplay,
  type WhitespaceHintDisplay
} from '../../shared/editor-settings'
import {
  TYLINA_RENDERED_EVENT,
  activateDocumentEditingSurface,
  activateSourceEditingSurface,
  applyDocumentBackspace,
  applyDocumentCompositionCancel,
  applyDocumentCompositionCommit,
  applyDocumentCompositionPreview,
  applyDocumentCut,
  applyDocumentDelete,
  applyDocumentDeletionTargetResolution,
  applyDocumentDragSelection,
  applyDocumentDoubleClickSelection,
  applyDocumentInsertLineBelow,
  applyDocumentCaretMappingResult,
  applyDocumentPaste,
  applyDocumentProviderMissPlaceholderAnchor,
  applyDocumentSelectionMove,
  applyDocumentShiftClickSelection,
  applyDocumentTargetMoveIntent,
  applyDocumentTextInput,
  applyEditorHistoryRedo,
  applyEditorHistoryUndo,
  applyIncrementalSvgRenderResult,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  applySelectionLadderExpansion,
  applySelectionLadderShrink,
  applySourceEditorSelection,
  applySourceLensPreviewDraft,
  canApplyDocumentTargetMoveResolution,
  canApplyResolvedDocumentDragSelection,
  canResolveSelectedRenderedCaret,
  canResolveSelectedRenderedSelection,
  cancelSourceLensPreviewDraft,
  commitSourceLensPreviewDraft,
  createPageOverlayCaretBox,
  createPageOverlaySelectionBox,
  createPagePointFromClientPoint,
  createDocumentDeletionTargetContext,
  createDocumentDeletionTargetProbeRange,
  createDocumentCaretMoveTargetRange,
  createDocumentTargetMoveContext,
  createDocumentTargetMoveIntent,
  createDocumentTargetMoveWorkspace,
  createDocumentWhitespaceHint,
  createEditorCompileDelayMs,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createInitialEditorState,
  createInitialLoadingEditorState,
  createRenderedEventDetail,
  createRenderedHitForPagePoint,
  createSelectedSourceText,
  createSelectedWorkspaceSourceText,
  createSourcePaneState,
  createSourceRangeBetweenSourceRanges,
  createCompileErrorSummary,
  createSourceRangeForSelection,
  createSourceSelectionForRange,
  emitRenderedEvent,
  markEditorCompileFailed,
  markEditorCompiling,
  openEditorSourceFile,
  setEditorMode,
  shouldOpenDocumentSelectionLensOnEnter,
  shouldRenderDocumentSourceSelectionRange,
  switchEditorWorkspaceMainFile,
  updateEditorSourceFile,
  type DocumentArrowDirection,
  type DocumentDeletionDirection,
  type DocumentMoveGranularity,
  type DocumentWhitespaceHint,
  type EditorState,
  type IncrementalSvgRenderStateResult,
  type Mode,
  type SourceSelection
} from './editor-state'
import {
  createIncrementalSvgDomRenderer,
  type IncrementalSvgDomRenderResult,
  type IncrementalSvgDomRenderer
} from './incremental-svg-dom-renderer'
import { resolveDocumentCollapsedSourceFeedback } from './document-feedback-resolution'
import {
  createClosedSourceLensCommitTarget,
  createCodeTriggerSourceLensDraft,
  createDocumentTargetSourceLensDraft,
  createInlineMathTriggerSourceLensDraft,
  createLabelAttachTargetSourceLensDraft,
  createLabelTriggerSourceLensDraft,
  createReferenceTriggerSourceLensDraft,
  createSourceLensDraftSessionKey,
  createSourceLensDraftReplacement,
  matchesClosedSourceLensCommitTarget,
  canCommitSourceLensDraftValue,
  hasSuccessfulSourceLensPreviewDraftForValue,
  shouldExitClosedSourceLensInvisibleTarget,
  shouldPreviewSourceLensDraftBeforeFinish,
  shouldUseDocumentTargetSourceLensExitMove,
  type ClosedSourceLensCommitTarget,
  type SourceLensDraft
} from './source-lens'
import { resolveDocumentInputBridgeNonComposingInput } from './document-input-bridge'
import {
  createDocumentPointerEndAction,
  isDocumentDragPastClickTolerance
} from './document-pointer-interaction'
import { SplitSurface } from './split-surface-ui'
import {
  createSourceEditorLanguageServiceSession,
  type SourceEditorLanguageServiceSession
} from './source-editor-language-service-session'
import type { SourceEditorDiagnosticMarker } from './source-editor-language-service-bridge'
import { createSourceEditorDocument } from './source-editor-model'
import {
  createSourceLensLanguageContext,
  type SourceLensLanguageContext
} from './source-lens-language-context'
import { SourcePane } from './source-pane-ui'
import { SourceLensButton, SourceLensEditor } from './source-lens-ui'
import { TemplateGalleryModal } from './template-gallery-ui'
import { WorkspaceSidebar } from './workspace-sidebar-ui'
import { createWorkspaceSidebarModel } from './workspace-ui-model'
import type { WorkspaceSidebarRecentEntry } from './workspace-ui-model'
import {
  applyPersistedWorkspaceOpenResultToState,
  createBrowsingWorkspaceRecordFromPersistedWorkspaceSession,
  createPersistedRecentEntryId,
  createEditorStateFromPersistedWorkspaceSession,
  createPersistedWorkspaceSessionFromEditorState,
  createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord,
  filterPersistedRecentEntriesByRemovedIds,
  mergePersistedRecentEntries,
  removePersistedRecentEntry,
  selectNextPersistedRecentEntryAfterRemoval
} from './workspace-persistence-model'
import type {
  PersistedRecentEntry,
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord
} from '../../shared/workspace-persistence'
import {
  createLatestOnlyAsyncQueue,
  type LatestOnlyAsyncQueue
} from './latest-only-async-queue'
import {
  createDocumentScrollAdjustment,
  createDocumentScrollTargetFromClientRects,
  queryDocumentScrollTargetRects
} from './document-scroll'
import {
  canApplyEditorCompileResult,
  createEditorCompileQueueRequest,
  type EditorCompileQueueRequest
} from './editor-compile-flow'

const nextProductMode: Record<Mode, Mode> = {
  document: 'split',
  source: 'split',
  split: 'document'
}

interface PreviewPagePoint {
  pageIndex: number
  pagePoint: { x: number; y: number }
}

interface PreviewPagePointerPoint extends PreviewPagePoint {
  clientPoint: { x: number; y: number }
  shiftKey: boolean
}

interface DocumentDragAnchor extends PreviewPagePointerPoint {
  renderGeneration: number
  sourceRevision: number
}

interface IncrementalSvgRenderJob {
  request: EditorCompileQueueRequest
  frame: IncrementalSvgFrame
}

const WORKSPACE_SIDEBAR_COLLAPSED_STORAGE_KEY = 'tylina.workspaceSidebarCollapsed'
const WHITESPACE_HINT_DISPLAY_STORAGE_KEY = 'tylina.whitespaceHintDisplay'
const DOCUMENT_SCROLL_REVEAL_MARGIN_PX = 48
type ActiveWhitespaceHintDisplay = Exclude<WhitespaceHintDisplay, 'off'>

function createInitialWorkspaceSidebarCollapsedState(): boolean {
  try {
    const storedIsCollapsed = window.localStorage.getItem(
      WORKSPACE_SIDEBAR_COLLAPSED_STORAGE_KEY
    )

    if (storedIsCollapsed === 'false') {
      return false
    }

    if (storedIsCollapsed === 'true') {
      return true
    }
  } catch {
    return true
  }

  return true
}

function persistWorkspaceSidebarCollapsedState(isCollapsed: boolean): void {
  try {
    window.localStorage.setItem(
      WORKSPACE_SIDEBAR_COLLAPSED_STORAGE_KEY,
      String(isCollapsed)
    )
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

function createInitialWhitespaceHintDisplayState(): WhitespaceHintDisplay {
  try {
    return (
      normalizeWhitespaceHintDisplay(
        window.localStorage.getItem(WHITESPACE_HINT_DISPLAY_STORAGE_KEY)
      ) ?? 'symbol'
    )
  } catch {
    return 'symbol'
  }
}

function persistWhitespaceHintDisplayState(display: WhitespaceHintDisplay): void {
  try {
    window.localStorage.setItem(WHITESPACE_HINT_DISPLAY_STORAGE_KEY, display)
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

function createWindowDocumentTitle(activeWorkspaceTitle: string): string {
  const title = activeWorkspaceTitle.trim()
  return title || 'Untitled'
}

function createDraftWorkspaceOpenResult({
  source,
  now
}: {
  source: string
  now: number
}): PersistedWorkspaceOpenResult {
  const draftId = createDraftIdFromTimestamp(now)
  const rootPath = `/drafts/${draftId}`
  const mainFilePath = `${rootPath}/main.typ`

  return {
    workspace: {
      rootPath,
      mainFilePath,
      activeSourceFilePath: mainFilePath,
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: source
        }
      },
      resources: {}
    },
    recentEntry: {
      kind: 'untitled',
      rootPath,
      mainFilePath,
      label: 'Untitled',
      contentSummary: null,
      updatedAt: now
    }
  }
}

function isBrowsingWorkspaceOpenResult(
  result: PersistedWorkspaceOpenResult
): result is PersistedWorkspaceOpenResult & {
  workspace: PersistedWorkspaceRecord & { mainFilePath: null; activeSourceFilePath: null }
} {
  return result.recentEntry.kind === 'workspace' && result.workspace.mainFilePath === null
}

function createWorkspaceMainFileOpenResult({
  workspace,
  filePath,
  now
}: {
  workspace: PersistedWorkspaceRecord
  filePath: string
  now: number
}): PersistedWorkspaceOpenResult {
  return {
    workspace: {
      ...workspace,
      mainFilePath: filePath,
      activeSourceFilePath: filePath
    },
    recentEntry: {
      kind: 'workspace',
      rootPath: workspace.rootPath,
      mainFilePath: filePath,
      label: createPathBasename(workspace.rootPath),
      updatedAt: now
    }
  }
}

function createPathBasename(path: string): string {
  const normalizedPath = path.replace(/\\/gu, '/').replace(/\/+$/u, '')
  return normalizedPath.slice(normalizedPath.lastIndexOf('/') + 1) || normalizedPath
}

function createDraftIdFromTimestamp(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (value: number): string => String(value).padStart(2, '0')

  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours()
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

function isPointerNearAppTitlebar(
  clientX: number,
  clientY: number,
  viewportWidth: number
): boolean {
  if (clientY < 0) {
    return false
  }

  if (clientY <= 58) {
    return true
  }

  return clientY <= 82 && clientX >= Math.max(0, viewportWidth - 168)
}

function createSourceLensLanguageContextForDraft({
  state,
  draft
}: {
  state: EditorState
  draft: SourceLensDraft | null
}): SourceLensLanguageContext | null {
  if (!draft || !state.workspace.files[draft.range.filePath]) {
    return null
  }

  const document = createSourceEditorDocument({
    workspace: state.workspace,
    filePath: draft.range.filePath
  })

  return createSourceLensLanguageContext({
    document,
    replaceRange: {
      start: draft.range.start.offset,
      end: draft.range.end.offset
    },
    value: draft.value,
    replacementPrefix: draft.replacementPrefix,
    replacementSuffix: draft.replacementSuffix,
    selection: draft.initialSelection ?? { start: 0, end: 0 },
    version: state.workspace.sourceRevision + 2 + (draft.languageVersion ?? 0)
  })
}

function createLanguageVersionedSourceLensDraft(draft: SourceLensDraft): SourceLensDraft {
  return {
    ...draft,
    languageVersion: 1
  }
}

type PendingAnchoredSourceLensTriggerKey = '$' | '#' | '@'

function isPendingAnchoredSourceLensTriggerKey(
  key: string
): key is PendingAnchoredSourceLensTriggerKey {
  return key === '$' || key === '#' || key === '@'
}

function createSourceLensTriggerDraftForKey(
  state: EditorState,
  key: PendingAnchoredSourceLensTriggerKey,
  options: { range?: SourceRange } = {}
): SourceLensDraft | null {
  switch (key) {
    case '$':
      return createInlineMathTriggerSourceLensDraft(state, options)
    case '#':
      return createCodeTriggerSourceLensDraft(state, options)
    case '@':
      return createReferenceTriggerSourceLensDraft(state, options)
  }
}

interface PendingAnchoredSourceLensTrigger {
  key: PendingAnchoredSourceLensTriggerKey
  range: SourceRange
  sourceRevision: number
}

export function App(): JSX.Element {
  const documentIntelligence = window.tylina?.documentIntelligence
  const sourceEditorLanguageService = window.tylina?.sourceEditorLanguageService
  const editorSettings = window.tylina?.editorSettings
  const workspacePersistence = window.tylina?.workspacePersistence
  const templateGallery = window.tylina?.templateGallery
  const [editorState, setEditorState] = useState<EditorState>(() =>
    documentIntelligence ? createInitialLoadingEditorState() : createInitialEditorState()
  )
  const editorStateRef = useRef(editorState)
  editorStateRef.current = editorState
  const compileQueueRef = useRef<LatestOnlyAsyncQueue<EditorCompileQueueRequest> | null>(null)
  const [sourceLensDraft, setSourceLensDraft] = useState<SourceLensDraft | null>(null)
  const sourceLensDraftRef = useRef<SourceLensDraft | null>(null)
  sourceLensDraftRef.current = sourceLensDraft
  const [incrementalSvgRenderJob, setIncrementalSvgRenderJob] =
    useState<IncrementalSvgRenderJob | null>(null)
  const [sourceLensFocusReturnRequest, setSourceLensFocusReturnRequest] = useState(0)
  const [sourceLensPendingFinish, setSourceLensPendingFinish] = useState(false)
  const [pendingAnchoredSourceLensTrigger, setPendingAnchoredSourceLensTrigger] =
    useState<PendingAnchoredSourceLensTrigger | null>(null)
  const pendingAnchoredSourceLensTriggerRef =
    useRef<PendingAnchoredSourceLensTrigger | null>(null)
  pendingAnchoredSourceLensTriggerRef.current = pendingAnchoredSourceLensTrigger
  const closedSourceLensCommitTargetRef =
    useRef<ClosedSourceLensCommitTarget | null>(null)
  const sourceLensExitMoveDirectionRef = useRef<DocumentArrowDirection | null>(null)
  const sourceLensExitMoveRequestRef = useRef(0)
  const [isWorkspaceSidebarCollapsed, setIsWorkspaceSidebarCollapsed] = useState(
    createInitialWorkspaceSidebarCollapsedState
  )
  const [whitespaceHintDisplay, setWhitespaceHintDisplay] = useState(
    createInitialWhitespaceHintDisplayState
  )
  const [isTitlebarChromeRevealed, setIsTitlebarChromeRevealed] = useState(false)
  const titlebarRevealTimeoutRef = useRef<number | null>(null)
  const [workspaceRecentEntries, setWorkspaceRecentEntries] = useState<
    PersistedRecentEntry[]
  >([])
  const [isTemplateGalleryOpen, setIsTemplateGalleryOpen] = useState(false)
  const [templateGalleryInitialSelectedSpec, setTemplateGalleryInitialSelectedSpec] =
    useState<string | null>(null)
  const [browsingWorkspaceRecord, setBrowsingWorkspaceRecord] =
    useState<PersistedWorkspaceRecord | null>(null)
  const browsingWorkspaceRecordRef = useRef(browsingWorkspaceRecord)
  browsingWorkspaceRecordRef.current = browsingWorkspaceRecord
  const workspaceRecentEntriesRef = useRef(workspaceRecentEntries)
  workspaceRecentEntriesRef.current = workspaceRecentEntries
  const removedRecentEntryIdsRef = useRef<Set<string>>(new Set())
  const [hasLoadedWorkspaceSession, setHasLoadedWorkspaceSession] = useState(
    () => !workspacePersistence
  )
  const [sourceEditorDiagnosticMarkers, setSourceEditorDiagnosticMarkers] = useState<
    SourceEditorDiagnosticMarker[]
  >([])
  const [sourceEditorLanguageServiceSession, setSourceEditorLanguageServiceSession] =
    useState<SourceEditorLanguageServiceSession | null>(null)
  const [syncedSourceEditorDocument, setSyncedSourceEditorDocument] = useState<{
    uri: string
    version: number
  } | null>(null)
  const documentDragAnchorRef = useRef<DocumentDragAnchor | null>(null)
  const documentDragRequestIdRef = useRef(0)
  const documentDragLastAppliedRequestIdRef = useRef(0)
  const documentCompositionActiveRef = useRef(false)
  const documentCompositionCommitTextRef = useRef<string | null>(null)
  const documentCompositionJustEndedRef = useRef(false)
  const sourceEditorLanguageServiceSessionRef =
    useRef<SourceEditorLanguageServiceSession | null>(null)
  const syncedSourceEditorDocumentRef = useRef<{ uri: string; version: number } | null>(
    null
  )
  const isBrowsingWorkspaceWithoutMain = browsingWorkspaceRecord?.mainFilePath === null
  const isProviderUnavailable = !documentIntelligence
  const sourceSelection = createSourceSelectionForRange({
    source: editorState.source,
    mainFilePath: editorState.workspace.mainFilePath,
    selectedSourceRange: editorState.selectedSourceRange
  })
  const isDocumentEditingSurfaceActive =
    editorState.mode === 'document' ||
    (editorState.mode === 'split' && editorState.activeEditingSurface === 'document')
  const canHandleDocumentKeys =
    isDocumentEditingSurfaceActive &&
    Boolean(documentIntelligence) &&
    editorState.preview.kind === 'typst'
  const canEditDocument =
    isDocumentEditingSurfaceActive &&
    Boolean(documentIntelligence && sourceSelection) &&
    editorState.preview.kind === 'typst'
  const selectedSourceText = createSelectedSourceText({
    source: editorState.source,
    mainFilePath: editorState.workspace.mainFilePath,
    selectedSourceRange: editorState.selectedSourceRange
  })
  const selectedWorkspaceSourceText = createSelectedWorkspaceSourceText({
    workspace: editorState.workspace,
    selectedSourceRange: editorState.selectedSourceRange
  })
  const activeWhitespaceHintDisplay: ActiveWhitespaceHintDisplay | null =
    whitespaceHintDisplay === 'off' ? null : whitespaceHintDisplay
  const documentWhitespaceHint = activeWhitespaceHintDisplay
    ? createDocumentWhitespaceHint(editorState)
    : null
  const sourcePaneState = createSourcePaneState(editorState)
  const sourceLensLanguageContext = createSourceLensLanguageContextForDraft({
    state: editorState,
    draft: sourceLensDraft
  })
  const isSourceLensLanguageServiceDocumentSynced = Boolean(
    sourceLensLanguageContext &&
      syncedSourceEditorDocument?.uri === sourceLensLanguageContext.document.uri &&
      syncedSourceEditorDocument.version === sourceLensLanguageContext.document.version
  )
  const workspaceSidebarModel = createWorkspaceSidebarModel({
    workspaces: [editorState.workspace],
    browsingWorkspace: browsingWorkspaceRecord,
    activeWorkspaceRootPath: browsingWorkspaceRecord?.rootPath ?? editorState.workspace.rootPath,
    activeFilePath: browsingWorkspaceRecord
      ? browsingWorkspaceRecord.activeSourceFilePath ?? undefined
      : sourcePaneState.filePath,
    recentEntries: workspaceRecentEntries,
    isCollapsed: isWorkspaceSidebarCollapsed,
    locale: navigator.language
  })
  const shouldShowSplitSurface = editorState.mode === 'split' || editorState.mode === 'source'
  const activeWorkspaceTitle =
    workspaceSidebarModel.recentEntries.find((entry) => entry.isActive)?.title ?? 'Untitled'
  const scheduleTitlebarHide = (delayMs: number): void => {
    if (titlebarRevealTimeoutRef.current !== null) {
      window.clearTimeout(titlebarRevealTimeoutRef.current)
    }

    titlebarRevealTimeoutRef.current = window.setTimeout(() => {
      setIsTitlebarChromeRevealed(false)
      titlebarRevealTimeoutRef.current = null
    }, delayMs)
  }
  const revealTitlebarChrome = (delayMs = 1200): void => {
    setIsTitlebarChromeRevealed(true)
    scheduleTitlebarHide(delayMs)
  }
  const handleAppPointerMove = (event: ReactPointerEvent<HTMLElement>): void => {
    if (isPointerNearAppTitlebar(event.clientX, event.clientY, window.innerWidth)) {
      revealTitlebarChrome()
      return
    }

    if (isTitlebarChromeRevealed) {
      scheduleTitlebarHide(280)
    }
  }
  const canCopyDocument = isDocumentEditingSurfaceActive && Boolean(selectedSourceText)
  const canCutDocument = canEditDocument && Boolean(selectedSourceText)
  const canOpenSourceLens =
    isDocumentEditingSurfaceActive &&
    Boolean(
      documentIntelligence &&
        selectedWorkspaceSourceText &&
        editorState.selectedRenderedSelectionBoxes.length > 0
    )
  const hasSourceLensPreviewDraft =
    editorState.pendingSourcePatch?.kind === 'source-lens-preview'
  const hasSuccessfulSourceLensPreviewDraft =
    hasSuccessfulSourceLensPreviewDraftForValue({
      state: editorState,
      draft: sourceLensDraft
    })
  const canCommitSourceLensDraft =
    canCommitSourceLensDraftValue({
      draft: sourceLensDraft,
      hasSuccessfulPreviewDraft: hasSuccessfulSourceLensPreviewDraft
    })
  const sourceLensError =
    sourceLensDraft && hasSourceLensPreviewDraft && editorState.compileStatus === 'failed'
      ? editorState.compileError
      : null
  const compileRequestKey = createEditorCompileRequestKey(editorState)
  const shouldShowCompileNotice =
    !isBrowsingWorkspaceWithoutMain &&
    editorState.compileStatus === 'failed' &&
    editorState.compileError

  useEffect(() => {
    return () => {
      if (titlebarRevealTimeoutRef.current !== null) {
        window.clearTimeout(titlebarRevealTimeoutRef.current)
      }
    }
  }, [])

  useEffect(() => {
    document.title = createWindowDocumentTitle(activeWorkspaceTitle)
  }, [activeWorkspaceTitle])

  useEffect(() => {
    if (!templateGallery) {
      return
    }

    return templateGallery.onShowBrowser((payload) => {
      setTemplateGalleryInitialSelectedSpec(payload?.spec ?? null)
      setIsTemplateGalleryOpen(true)
    })
  }, [templateGallery])

  useEffect(() => {
    if (!sourceEditorLanguageService) {
      return
    }

    const session = createSourceEditorLanguageServiceSession({
      api: sourceEditorLanguageService,
      onDiagnosticMarkers: setSourceEditorDiagnosticMarkers
    })
    sourceEditorLanguageServiceSessionRef.current = session
    setSourceEditorLanguageServiceSession(session)

    return () => {
      syncedSourceEditorDocumentRef.current = null
      setSyncedSourceEditorDocument(null)
      if (sourceEditorLanguageServiceSessionRef.current === session) {
        sourceEditorLanguageServiceSessionRef.current = null
        setSourceEditorLanguageServiceSession(null)
      }
      setSourceEditorDiagnosticMarkers([])
      session.dispose()
    }
  }, [sourceEditorLanguageService])

  useEffect(() => {
    const session = sourceEditorLanguageServiceSessionRef.current
    if (!session) {
      return
    }

    if (
      !sourceLensLanguageContext &&
      (editorState.mode === 'document' || isBrowsingWorkspaceWithoutMain)
    ) {
      const syncedDocument = syncedSourceEditorDocumentRef.current
      if (syncedDocument) {
        syncedSourceEditorDocumentRef.current = null
        setSyncedSourceEditorDocument(null)
        setSourceEditorDiagnosticMarkers([])
        void sourceEditorLanguageServiceSessionRef.current
          ?.closeWorkspaceDocuments()
          .catch(() => undefined)
      }
      return
    }

    const document = sourceLensLanguageContext?.document ?? sourcePaneState.document
    let cancelled = false

    const syncSourceEditorDocument = async (): Promise<void> => {
      try {
        await session.syncDocument({
          workspace: editorState.workspace,
          document
        })
        if (!cancelled) {
          const syncedDocument = { uri: document.uri, version: document.version }
          syncedSourceEditorDocumentRef.current = syncedDocument
          setSyncedSourceEditorDocument(syncedDocument)
        }
      } catch (error) {
        if (!cancelled) {
          syncedSourceEditorDocumentRef.current = null
          setSyncedSourceEditorDocument(null)
        }
        console.error('Source editor LSP sync failed', error)
      }
    }

    void syncSourceEditorDocument()

    return () => {
      cancelled = true
    }
  }, [
    editorState.mode,
    editorState.workspace,
    isBrowsingWorkspaceWithoutMain,
    sourceEditorLanguageService,
    sourceLensLanguageContext?.document.uri,
    sourceLensLanguageContext?.document.version,
    sourceLensLanguageContext?.document.text,
    sourcePaneState.document.uri,
    sourcePaneState.document.version,
    sourcePaneState.document.text
  ])

  useEffect(() => {
    emitRenderedEvent(window, createRenderedEventDetail(editorState))
  }, [editorState])

  useEffect(() => {
    if (!editorSettings) {
      return
    }

    void editorSettings
      .updateWhitespaceHintDisplay(whitespaceHintDisplay)
      .catch((error) => console.error('Whitespace hint setting sync failed', error))
  }, [editorSettings, whitespaceHintDisplay])

  useEffect(() => {
    if (!editorSettings) {
      return
    }

    return editorSettings.onWhitespaceHintDisplayChange((display) => {
      setWhitespaceHintDisplay(display)
      persistWhitespaceHintDisplayState(display)
    })
  }, [editorSettings])

  useEffect(() => {
    if (!workspacePersistence) {
      setHasLoadedWorkspaceSession(true)
      return
    }

    let cancelled = false

    void workspacePersistence
      .loadSession()
      .then((session) => {
        if (cancelled) {
          return
        }

        if (session) {
          const browsingWorkspace =
            createBrowsingWorkspaceRecordFromPersistedWorkspaceSession(session)
          setWorkspaceRecentEntries(session.recentEntries)
          if (browsingWorkspace) {
            setBrowsingWorkspaceRecord(browsingWorkspace)
          } else {
            setBrowsingWorkspaceRecord(null)
            setEditorState(
              createEditorStateFromPersistedWorkspaceSession(session, {
                hasDocumentIntelligence: Boolean(documentIntelligence)
              })
            )
          }
          setIsWorkspaceSidebarCollapsed(session.sidebarCollapsed)
          persistWorkspaceSidebarCollapsedState(session.sidebarCollapsed)
        } else {
          applyPersistedWorkspaceOpenResult(
            createDraftWorkspaceOpenResult({
              source: '',
              now: Date.now()
            })
          )
        }
        setHasLoadedWorkspaceSession(true)
      })
      .catch((error) => {
        if (!cancelled) {
          console.error('Workspace session load failed', error)
          setHasLoadedWorkspaceSession(true)
        }
      })

    return () => {
      cancelled = true
    }
  }, [documentIntelligence, workspacePersistence])

  useEffect(() => {
    if (!workspacePersistence || !hasLoadedWorkspaceSession) {
      return
    }

    const saveTimeoutId = window.setTimeout(() => {
      const browsingWorkspace = browsingWorkspaceRecordRef.current
      const session =
        browsingWorkspace?.mainFilePath === null
          ? createPersistedWorkspaceSessionFromBrowsingWorkspaceRecord({
              record: browsingWorkspace,
              sidebarCollapsed: isWorkspaceSidebarCollapsed,
              mode: editorStateRef.current.mode === 'split' ? 'split' : 'document',
              recentEntries: workspaceRecentEntriesRef.current
            })
          : createPersistedWorkspaceSessionFromEditorState({
              state: editorStateRef.current,
              sidebarCollapsed: isWorkspaceSidebarCollapsed,
              recentEntries: workspaceRecentEntriesRef.current
            })
      const filteredSession = {
        ...session,
        recentEntries: filterPersistedRecentEntriesByRemovedIds(
          session.recentEntries,
          removedRecentEntryIdsRef.current
        )
      }

      void workspacePersistence
        .saveSession(filteredSession)
        .catch((error) => console.error('Workspace session save failed', error))
    }, 250)

    return () => {
      window.clearTimeout(saveTimeoutId)
    }
  }, [
    workspacePersistence,
    hasLoadedWorkspaceSession,
    editorState.workspace,
    editorState.mode,
    editorState.activeSourceFilePath,
    workspaceRecentEntries,
    isWorkspaceSidebarCollapsed
  ])

  useEffect(() => {
    if (!sourceLensDraft) {
      return
    }

    if (
      !isDocumentEditingSurfaceActive ||
      editorState.workspace.sourceRevision !== sourceLensDraft.sourceRevision ||
      !isSameSourceRange(editorState.selectedSourceRange, sourceLensDraft.range)
    ) {
      setEditorState((currentState) => cancelSourceLensPreviewDraft(currentState))
      sourceLensDraftRef.current = null
      setSourceLensDraft(null)
    }
  }, [
    editorState.mode,
    editorState.activeEditingSurface,
    editorState.workspace.sourceRevision,
    editorState.selectedSourceRange?.filePath,
    editorState.selectedSourceRange?.start.offset,
    editorState.selectedSourceRange?.end.offset,
    sourceLensDraft
  ])

  useEffect(() => {
    if (!pendingAnchoredSourceLensTrigger) {
      return
    }

    if (sourceLensDraft) {
      updatePendingAnchoredSourceLensTrigger(null)
      return
    }

    if (
      !isDocumentEditingSurfaceActive ||
      editorState.workspace.sourceRevision !==
        pendingAnchoredSourceLensTrigger.sourceRevision
    ) {
      updatePendingAnchoredSourceLensTrigger(null)
      return
    }

    const triggerDraft = createSourceLensTriggerDraftForKey(
      editorState,
      pendingAnchoredSourceLensTrigger.key,
      { range: pendingAnchoredSourceLensTrigger.range }
    )
    if (!triggerDraft) {
      return
    }

    updatePendingAnchoredSourceLensTrigger(null)
    openSourceLensDraft(triggerDraft)
  }, [
    editorState.compileStatus,
    editorState.mode,
    editorState.activeEditingSurface,
    editorState.workspace.sourceRevision,
    editorState.selectedSourceRange?.filePath,
    editorState.selectedSourceRange?.start.offset,
    editorState.selectedSourceRange?.end.offset,
    editorState.selectedRenderedPositions.length,
    isDocumentEditingSurfaceActive,
    pendingAnchoredSourceLensTrigger,
    sourceLensDraft
  ])

  useEffect(() => {
    if (!sourceLensDraft) {
      if (sourceLensPendingFinish) {
        setSourceLensPendingFinish(false)
      }
      return
    }

    if (!sourceLensPendingFinish) {
      return
    }

    if (canCommitSourceLensDraft) {
      setSourceLensPendingFinish(false)
      handleCommitSourceLens()
      return
    }

    if (sourceLensError) {
      setSourceLensPendingFinish(false)
      handleCancelSourceLens()
    }
  }, [canCommitSourceLensDraft, sourceLensDraft, sourceLensError, sourceLensPendingFinish])

  useEffect(() => {
    const direction = sourceLensExitMoveDirectionRef.current
    if (!direction || sourceLensDraft) {
      return
    }

    sourceLensExitMoveDirectionRef.current = null
    const requestId = sourceLensExitMoveRequestRef.current + 1
    sourceLensExitMoveRequestRef.current = requestId
    resolveDocumentTargetMoveFromState(editorStateRef.current, direction, 'character', () => {
      if (sourceLensExitMoveRequestRef.current === requestId) {
        sourceLensExitMoveRequestRef.current = 0
      }
    })
  }, [
    sourceLensDraft,
    editorState.workspace.sourceRevision,
    editorState.selectedSourceRange?.filePath,
    editorState.selectedSourceRange?.start.offset,
    editorState.selectedSourceRange?.end.offset
  ])

  useEffect(() => {
    openDocumentTargetSourceLensDraftIfNeeded()
  }, [
    editorState.mode,
    editorState.activeEditingSurface,
    editorState.compileStatus,
    editorState.workspace.sourceRevision,
    editorState.documentInvisibleSourceTarget?.range.filePath,
    editorState.documentInvisibleSourceTarget?.range.start.offset,
    editorState.documentInvisibleSourceTarget?.range.end.offset,
    editorState.documentInvisibleSourceTarget?.anchorBoxes.length,
    editorState.documentProviderCoarseTarget?.range.filePath,
    editorState.documentProviderCoarseTarget?.range.start.offset,
    editorState.documentProviderCoarseTarget?.range.end.offset,
    editorState.documentProviderCoarseTarget?.anchorBoxes.length,
    sourceLensDraft
  ])

  useEffect(() => {
    if (!documentIntelligence) {
      compileQueueRef.current?.dispose()
      compileQueueRef.current = null
      return
    }

    const compileQueue = createLatestOnlyAsyncQueue<
      EditorCompileQueueRequest,
      IncrementalSvgFrame
    >({
      getKey: (request) => request.queueKey,
      run: (request) =>
        documentIntelligence.compileToIncrementalSvgFrame({
          workspace: request.workspace,
          full: request.baseSourceRevision === null
        }),
      onResolve: (request, frame) => {
        if (canApplyEditorCompileResult(editorStateRef.current, request)) {
          setIncrementalSvgRenderJob({ request, frame })
        }
      },
      onReject: (request, error) => {
        setEditorState((currentState) =>
          canApplyEditorCompileResult(currentState, request)
            ? markEditorCompileFailed(currentState, createCompileErrorSummary(error))
            : currentState
        )
      }
    })

    compileQueueRef.current = compileQueue
    return () => {
      compileQueue.dispose()
      if (compileQueueRef.current === compileQueue) {
        compileQueueRef.current = null
      }
    }
  }, [documentIntelligence])

  useEffect(() => {
    if (!documentIntelligence || !hasLoadedWorkspaceSession || isBrowsingWorkspaceWithoutMain) {
      return
    }

    const request = createEditorCompileQueueRequest(editorState)
    const compileDelayMs = createEditorCompileDelayMs(editorState)
    let compileTimeoutId: number | null = null

    const compile = (): void => {
      setEditorState((currentState) =>
        canApplyEditorCompileResult(currentState, request)
          ? markEditorCompiling(currentState)
          : currentState
      )

      compileQueueRef.current?.enqueue(request)
    }

    if (compileDelayMs > 0) {
      compileTimeoutId = window.setTimeout(compile, compileDelayMs)
    } else {
      compile()
    }

    return () => {
      if (compileTimeoutId !== null) {
        window.clearTimeout(compileTimeoutId)
      }
    }
  }, [
    documentIntelligence,
    hasLoadedWorkspaceSession,
    isBrowsingWorkspaceWithoutMain,
    compileRequestKey
  ])

  useEffect(() => {
    if (!documentIntelligence) {
      return
    }

    const shouldResolveCaret = canResolveSelectedRenderedCaret(editorState)
    const shouldResolveSelection = canResolveSelectedRenderedSelection(editorState)
    if (!shouldResolveCaret && !shouldResolveSelection) {
      return
    }

    const workspace = createEditorCompileWorkspace(editorState)
    const mappingRequestKey = createEditorCompileRequestKey(editorState)
    const selectedRange = editorState.selectedSourceRange
    const selectedSource =
      workspace.files[selectedRange.filePath]?.contents ?? editorState.source
    let cancelled = false

    const renderedMappingPromise = shouldResolveSelection
      ? shouldRenderDocumentSourceSelectionRange(selectedRange, selectedSource)
        ? documentIntelligence
            .renderedSelectionBoxesForSourceRange({
              workspace,
              filePath: selectedRange.filePath,
              startOffset: selectedRange.start.offset,
              endOffset: selectedRange.end.offset
            })
            .then((boxes) => ({
              kind: 'selection' as const,
              boxes
            }))
        : Promise.resolve({
            kind: 'selection' as const,
            boxes: []
          })
      : resolveDocumentCollapsedSourceFeedback({
          documentIntelligence,
          workspace,
          filePath: selectedRange.filePath,
          offset: selectedRange.start.offset
        })

    void renderedMappingPromise
      .then((result) => {
        if (cancelled) {
          return
        }

        const currentStateBeforeMapping = editorStateRef.current
        const canApplyMappingToCurrentState =
          createEditorCompileRequestKey(currentStateBeforeMapping) === mappingRequestKey &&
          createEditorCompileWorkspace(currentStateBeforeMapping).renderGeneration ===
            workspace.renderGeneration &&
          createEditorCompileWorkspace(currentStateBeforeMapping).sourceRevision ===
            workspace.sourceRevision &&
          currentStateBeforeMapping.compileStatus === 'success' &&
          currentStateBeforeMapping.preview.kind === 'typst' &&
          isSameSourceRange(currentStateBeforeMapping.selectedSourceRange, selectedRange)

        if (canApplyMappingToCurrentState) {
          const closedSourceLensCommitTarget = closedSourceLensCommitTargetRef.current
          if (
            result.kind === 'target' &&
            shouldExitClosedSourceLensInvisibleTarget({
              commitTarget: closedSourceLensCommitTarget,
              sourceRevision: currentStateBeforeMapping.workspace.sourceRevision,
              selectedSourceRange: currentStateBeforeMapping.selectedSourceRange,
              target: result.target
            })
          ) {
            closedSourceLensCommitTargetRef.current = null
            sourceLensExitMoveDirectionRef.current = 'right'
          } else if (
            matchesClosedSourceLensCommitTarget({
              commitTarget: closedSourceLensCommitTarget,
              sourceRevision: currentStateBeforeMapping.workspace.sourceRevision,
              selectedSourceRange: currentStateBeforeMapping.selectedSourceRange
            })
          ) {
            closedSourceLensCommitTargetRef.current = null
          }
        }

        setEditorState((currentState) => {
          if (
            createEditorCompileRequestKey(currentState) !== mappingRequestKey ||
            createEditorCompileWorkspace(currentState).renderGeneration !==
              workspace.renderGeneration ||
            createEditorCompileWorkspace(currentState).sourceRevision !==
              workspace.sourceRevision ||
            currentState.compileStatus !== 'success' ||
            currentState.preview.kind !== 'typst' ||
            !isSameSourceRange(currentState.selectedSourceRange, selectedRange)
          ) {
            return currentState
          }

          if (result.kind === 'selection') {
            return applySelectedRenderedSelectionBoxes(currentState, result.boxes)
          }

          return applyDocumentCaretMappingResult(currentState, result)
        })
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [
    documentIntelligence,
    editorState.compileStatus,
    editorState.preview.kind,
    Boolean(editorState.pendingSourcePatch),
    createEditorCompileRequestKey(editorState),
    editorState.workspace.renderGeneration,
    editorState.workspace.sourceRevision,
    editorState.selectedSourceRange?.filePath,
    editorState.selectedSourceRange?.start.offset,
    editorState.selectedSourceRange?.end.offset
  ])

  const handleIncrementalSvgRenderResult = (
    request: EditorCompileQueueRequest,
    result: IncrementalSvgRenderStateResult
  ): void => {
    setIncrementalSvgRenderJob((currentJob) =>
      currentJob?.request.queueKey === request.queueKey ? null : currentJob
    )
    setEditorState((currentState) =>
      canApplyEditorCompileResult(currentState, request)
        ? applyIncrementalSvgRenderResult(currentState, result)
        : currentState
    )
  }

  const handleIncrementalSvgRenderError = (
    request: EditorCompileQueueRequest,
    error: unknown
  ): void => {
    setIncrementalSvgRenderJob((currentJob) =>
      currentJob?.request.queueKey === request.queueKey ? null : currentJob
    )
    if (request.baseSourceRevision !== null) {
      compileQueueRef.current?.enqueue(
        createEditorCompileQueueRequest(editorStateRef.current, {
          forceFullRender: true
        })
      )
      return
    }

    console.error('Incremental SVG render failed after full render reset', error)
  }

  const handleIncrementalSvgRendererReset = (): void => {
    if (!documentIntelligence || editorStateRef.current.preview.kind !== 'typst') {
      return
    }

    compileQueueRef.current?.enqueue(
      createEditorCompileQueueRequest(editorStateRef.current, {
        forceFullRender: true
      })
    )
  }

  return (
    <main
      className={`app mode-${editorState.mode}`}
      data-testid="tylina-root"
      data-preview-kind={editorState.preview.kind}
      data-compile-status={editorState.compileStatus}
      data-provider-status={isProviderUnavailable ? 'unavailable' : 'available'}
      data-rendered-event={TYLINA_RENDERED_EVENT}
      data-workspace-sidebar-collapsed={isWorkspaceSidebarCollapsed ? 'true' : 'false'}
      data-titlebar-revealed={isTitlebarChromeRevealed ? 'true' : 'false'}
      onPointerMove={handleAppPointerMove}
      onPointerLeave={() => scheduleTitlebarHide(200)}
    >
      <WorkspaceSidebar
        model={workspaceSidebarModel}
        onRequestOpenItem={handleRequestOpenItem}
        onCreateDraft={handleCreateDraftWorkspace}
        onOpenRecentEntry={handleOpenRecentEntry}
        onDeleteRecentEntry={handleDeleteRecentEntry}
        onOpenSourceFile={handleOpenWorkspaceSourceFile}
        onSwitchMainFile={handleSwitchWorkspaceMainFile}
      />
      <div className="appTitlebar" aria-label="Window controls">
        <div className="appTitlebarControls">
          <button
            className="workspaceSidebarTopToggle"
            type="button"
            title={isWorkspaceSidebarCollapsed ? 'Open workspaces' : 'Close workspaces'}
            aria-label={isWorkspaceSidebarCollapsed ? 'Open workspaces' : 'Close workspaces'}
            onClick={() =>
              setIsWorkspaceSidebarCollapsed((isCollapsed) => {
                const nextIsCollapsed = !isCollapsed
                persistWorkspaceSidebarCollapsedState(nextIsCollapsed)
                return nextIsCollapsed
              })
            }
          >
            {isWorkspaceSidebarCollapsed ? (
              <IconLayoutSidebarLeftExpand size={17} stroke={1.8} aria-hidden="true" />
            ) : (
              <IconLayoutSidebarLeftCollapse size={17} stroke={1.8} aria-hidden="true" />
            )}
          </button>
          <button
            className="modeButton"
            type="button"
            title={`Current mode: ${editorState.mode}. Click to switch.`}
            aria-label={`Switch editor mode. Current mode: ${editorState.mode}.`}
            onClick={() =>
              setEditorState((currentState) =>
                setEditorMode(currentState, nextProductMode[currentState.mode])
              )
            }
          >
            <IconColumns2 size={17} stroke={1.8} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="editorShell">
        {shouldShowCompileNotice ? (
          <div className="compileNotice" data-testid="compile-notice" role="status">
            <strong>Compile failed</strong>
            <span>{editorState.compileError}</span>
          </div>
        ) : null}

        {isProviderUnavailable ? (
          <div
            className="providerNotice"
            data-testid="provider-notice"
            role="status"
            aria-label="Typst engine unavailable. Real preview and source mapping are disabled."
          >
            <strong>Typst engine unavailable.</strong>
            <span>Real preview and source mapping are disabled.</span>
          </div>
        ) : null}

        {isBrowsingWorkspaceWithoutMain ? (
          <WorkspaceNoMainDocumentSurface workspace={browsingWorkspaceRecord} />
        ) : shouldShowSplitSurface ? (
          <SplitSurface
            sourcePane={
              <SourcePane
                sourceDocument={sourcePaneState.document}
                source={sourcePaneState.source}
                sourceSelection={sourcePaneState.sourceSelection}
                diagnosticMarkers={sourceEditorDiagnosticMarkers}
                languageServiceSession={sourceEditorLanguageServiceSession}
                isLanguageServiceDocumentSynced={
                  syncedSourceEditorDocument?.uri === sourcePaneState.document.uri &&
                  syncedSourceEditorDocument.version === sourcePaneState.document.version
                }
                isActive={editorState.activeEditingSurface === 'source'}
                onActivate={handleActivateSourceSurface}
                onChange={(source) =>
                  setEditorState((currentState) =>
                    updateEditorSourceFile(currentState, sourcePaneState.filePath, source)
                  )
                }
                onSelectSourceRange={(selection) =>
                  handleSourceSelection(sourcePaneState.filePath, sourcePaneState.source, selection)
                }
              />
            }
            documentPane={
              <PreviewPane
                lines={editorState.preview.lines}
                svgPages={editorState.preview.svgPages}
                documentWhitespaceHint={documentWhitespaceHint}
                whitespaceHintDisplay={activeWhitespaceHintDisplay}
                selectedRenderedPositions={editorState.selectedRenderedPositions}
                selectedRenderedSelectionBoxes={editorState.selectedRenderedSelectionBoxes}
                sourceLensDraft={sourceLensDraft}
                documentFocusRequest={sourceLensFocusReturnRequest}
                canCommitSourceLensDraft={canCommitSourceLensDraft}
                canOpenSourceLens={canOpenSourceLens}
                sourceLensLanguageContext={sourceLensLanguageContext}
                isSourceLensLanguageServiceDocumentSynced={
                  isSourceLensLanguageServiceDocumentSynced
                }
                sourceEditorLanguageServiceSession={sourceEditorLanguageServiceSession}
                sourceEditorDiagnosticMarkers={sourceEditorDiagnosticMarkers}
                previewKind={editorState.preview.kind}
                compileStatus={editorState.compileStatus}
                compileError={editorState.compileError}
                incrementalSvgRenderJob={incrementalSvgRenderJob}
                onIncrementalSvgRenderResult={handleIncrementalSvgRenderResult}
                onIncrementalSvgRenderError={handleIncrementalSvgRenderError}
                onIncrementalSvgRendererReset={handleIncrementalSvgRendererReset}
                onPagePoint={
                  documentIntelligence && editorState.preview.kind === 'typst'
                    ? handlePreviewPagePoint
                    : undefined
                }
                onPageDragStart={
                  documentIntelligence && editorState.preview.kind === 'typst'
                    ? handlePreviewPageDragStart
                    : undefined
                }
                onPageDragMove={
                  documentIntelligence && editorState.preview.kind === 'typst'
                    ? handlePreviewPageDragMove
                    : undefined
                }
                onPageDragEnd={
                  documentIntelligence && editorState.preview.kind === 'typst'
                    ? handlePreviewPageDragEnd
                    : undefined
                }
                onPageDoubleClick={
                  documentIntelligence && editorState.preview.kind === 'typst'
                    ? handlePreviewPageDoubleClick
                    : undefined
                }
                onKeyDown={canHandleDocumentKeys ? handleDocumentKeyDown : undefined}
                onCopy={canCopyDocument ? handleDocumentCopy : undefined}
                onCut={canCutDocument ? handleDocumentCut : undefined}
                onPaste={canEditDocument ? handleDocumentPaste : undefined}
                onCompositionStart={canEditDocument ? handleDocumentCompositionStart : undefined}
                onCompositionEnd={canEditDocument ? handleDocumentCompositionEnd : undefined}
                onInput={canEditDocument ? handleDocumentInputBridgeInput : undefined}
                onActivateDocumentSurface={handleActivateDocumentSurface}
                onOpenSourceLens={handleOpenSourceLens}
                onChangeSourceLensDraft={handleChangeSourceLensDraft}
                onCommitSourceLens={handleCommitSourceLens}
                onCancelSourceLens={handleCancelSourceLens}
                onRequestSourceLensFinish={requestSourceLensFinish}
              />
            }
          />
        ) : (
          <PreviewPane
            lines={editorState.preview.lines}
            svgPages={editorState.preview.svgPages}
            documentWhitespaceHint={documentWhitespaceHint}
            whitespaceHintDisplay={activeWhitespaceHintDisplay}
            selectedRenderedPositions={editorState.selectedRenderedPositions}
            selectedRenderedSelectionBoxes={editorState.selectedRenderedSelectionBoxes}
            sourceLensDraft={sourceLensDraft}
            documentFocusRequest={sourceLensFocusReturnRequest}
            canCommitSourceLensDraft={canCommitSourceLensDraft}
            canOpenSourceLens={canOpenSourceLens}
            sourceLensLanguageContext={sourceLensLanguageContext}
            isSourceLensLanguageServiceDocumentSynced={
              isSourceLensLanguageServiceDocumentSynced
            }
            sourceEditorLanguageServiceSession={sourceEditorLanguageServiceSession}
            sourceEditorDiagnosticMarkers={sourceEditorDiagnosticMarkers}
            previewKind={editorState.preview.kind}
            compileStatus={editorState.compileStatus}
            compileError={editorState.compileError}
            incrementalSvgRenderJob={incrementalSvgRenderJob}
            onIncrementalSvgRenderResult={handleIncrementalSvgRenderResult}
            onIncrementalSvgRenderError={handleIncrementalSvgRenderError}
            onIncrementalSvgRendererReset={handleIncrementalSvgRendererReset}
            onPagePoint={
              documentIntelligence && editorState.preview.kind === 'typst'
                ? handlePreviewPagePoint
                : undefined
            }
            onPageDragStart={
              documentIntelligence && editorState.preview.kind === 'typst'
                ? handlePreviewPageDragStart
                : undefined
            }
            onPageDragMove={
              documentIntelligence && editorState.preview.kind === 'typst'
                ? handlePreviewPageDragMove
                : undefined
            }
            onPageDragEnd={
              documentIntelligence && editorState.preview.kind === 'typst'
                ? handlePreviewPageDragEnd
                : undefined
            }
            onPageDoubleClick={
              documentIntelligence && editorState.preview.kind === 'typst'
                ? handlePreviewPageDoubleClick
                : undefined
            }
            onKeyDown={canHandleDocumentKeys ? handleDocumentKeyDown : undefined}
            onCopy={canCopyDocument ? handleDocumentCopy : undefined}
            onCut={canCutDocument ? handleDocumentCut : undefined}
            onPaste={canEditDocument ? handleDocumentPaste : undefined}
            onCompositionStart={canEditDocument ? handleDocumentCompositionStart : undefined}
            onCompositionEnd={canEditDocument ? handleDocumentCompositionEnd : undefined}
            onInput={canEditDocument ? handleDocumentInputBridgeInput : undefined}
            onActivateDocumentSurface={handleActivateDocumentSurface}
            onOpenSourceLens={handleOpenSourceLens}
            onChangeSourceLensDraft={handleChangeSourceLensDraft}
            onCommitSourceLens={handleCommitSourceLens}
            onCancelSourceLens={handleCancelSourceLens}
            onRequestSourceLensFinish={requestSourceLensFinish}
          />
        )}
      </div>
      {templateGallery ? (
        <TemplateGalleryModal
          api={templateGallery}
          initialSelectedSpec={templateGalleryInitialSelectedSpec}
          isOpen={isTemplateGalleryOpen}
          onClose={() => setIsTemplateGalleryOpen(false)}
          onOpenResult={applyPersistedWorkspaceOpenResult}
        />
      ) : null}
    </main>
  )

  function resolveDocumentTargetMove(
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity = 'character'
  ): void {
    resolveDocumentTargetMoveFromState(editorStateRef.current, direction, granularity)
  }

  function resolveDocumentTargetMoveFromState(
    sourceState: EditorState,
    direction: DocumentArrowDirection,
    granularity: DocumentMoveGranularity = 'character',
    onSettled?: () => void
  ): void {
    if (!documentIntelligence) {
      onSettled?.()
      return
    }

    const candidateRange = createDocumentCaretMoveTargetRange(
      sourceState,
      direction,
      granularity
    )
    if (!candidateRange) {
      onSettled?.()
      return
    }

    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const requestKey = createEditorCompileRequestKey(sourceState)
    const previousRange = sourceState.selectedSourceRange
    const context = createDocumentTargetMoveContext(sourceState, direction)

    void documentIntelligence
      .documentTargetForSourceOffset({
        workspace,
        filePath: candidateRange.filePath,
        offset: candidateRange.start.offset,
        context
      })
      .then((target) => {
        setEditorState((currentState) => {
          if (!canApplyDocumentTargetMoveResolution(currentState, {
            requestKey,
            workspace,
            previousRange
          })) {
            return currentState
          }

          const intent = createDocumentTargetMoveIntent({
            candidateRange,
            direction,
            target
          })

          return applyDocumentTargetMoveIntent(currentState, intent) ?? currentState
        })
      })
      .catch(() => undefined)
      .finally(() => onSettled?.())
  }

  function resolveDocumentDeletion(direction: DocumentDeletionDirection): void {
    if (!documentIntelligence) {
      setEditorState((currentState) =>
        direction === 'backspace'
          ? applyDocumentBackspace(currentState)
          : applyDocumentDelete(currentState)
      )
      return
    }

    const sourceState = editorStateRef.current
    const probeRange = createDocumentDeletionTargetProbeRange(sourceState, direction)
    const context = createDocumentDeletionTargetContext(sourceState, direction)
    if (!probeRange || !context || !sourceState.selectedSourceRange) {
      setEditorState((currentState) =>
        direction === 'backspace'
          ? applyDocumentBackspace(currentState)
          : applyDocumentDelete(currentState)
      )
      return
    }

    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const requestKey = createEditorCompileRequestKey(sourceState)
    const previousRange = sourceState.selectedSourceRange

    void documentIntelligence
      .documentTargetForSourceOffset({
        workspace,
        filePath: sourceState.selectedSourceRange.filePath,
        offset: sourceState.selectedSourceRange.start.offset,
        context
      })
      .then((target) => {
        setEditorState((currentState) => {
          if (!canApplyDocumentTargetMoveResolution(currentState, {
            requestKey,
            workspace,
            previousRange
          })) {
            return currentState
          }

          return applyDocumentDeletionTargetResolution(currentState, direction, target)
        })
      })
      .catch(() => undefined)
  }

  function openSourceLensDraft(triggerDraft: SourceLensDraft): void {
    const nextDraft = createLanguageVersionedSourceLensDraft(triggerDraft)
    updatePendingAnchoredSourceLensTrigger(null)
    sourceLensDraftRef.current = nextDraft
    setSourceLensDraft(nextDraft)
  }

  function updatePendingAnchoredSourceLensTrigger(
    trigger: PendingAnchoredSourceLensTrigger | null
  ): void {
    pendingAnchoredSourceLensTriggerRef.current = trigger
    setPendingAnchoredSourceLensTrigger(trigger)
  }

  function requestAnchoredSourceLensTrigger(
    key: PendingAnchoredSourceLensTriggerKey
  ): boolean {
    const sourceState = editorStateRef.current
    const range =
      sourceState.selectedSourceRange ?? createEmptyDocumentStartSourceRange(sourceState)
    if (!range || range.start.offset !== range.end.offset) {
      return false
    }

    updatePendingAnchoredSourceLensTrigger({
      key,
      range,
      sourceRevision: sourceState.workspace.sourceRevision
    })
    setEditorState((currentState) =>
      applyDocumentTargetMoveIntent(currentState, {
        kind: 'placeholder-anchor',
        range
      }) ?? currentState
    )
    return true
  }

  function openDocumentTargetSourceLensDraftIfNeeded(): void {
    if (sourceLensDraft || sourceLensExitMoveRequestRef.current !== 0) {
      return
    }

    const documentTargetDraft = createDocumentTargetSourceLensDraft(editorState)
    if (!documentTargetDraft) {
      return
    }

    setSourceLensDraft(createLanguageVersionedSourceLensDraft(documentTargetDraft))
  }

  function resolveLabelAttachTrigger(): void {
    if (!documentIntelligence) {
      setEditorState((currentState) => applyDocumentTextInput(currentState, '<'))
      return
    }

    const sourceState = editorStateRef.current
    const selectedRange = sourceState.selectedSourceRange
    if (!selectedRange || selectedRange.start.offset !== selectedRange.end.offset) {
      setEditorState((currentState) => applyDocumentTextInput(currentState, '<'))
      return
    }

    const workspace = createDocumentTargetMoveWorkspace(sourceState)
    const requestKey = createEditorCompileRequestKey(sourceState)
    const previousRange = selectedRange

    void documentIntelligence
      .labelAttachTargetForSourceOffset({
        workspace,
        filePath: selectedRange.filePath,
        offset: selectedRange.start.offset
      })
      .then((target) => {
        const currentState = editorStateRef.current
        if (
          !canApplyDocumentTargetMoveResolution(currentState, {
            requestKey,
            workspace,
            previousRange
          })
        ) {
          return
        }

        const triggerDraft = createLabelAttachTargetSourceLensDraft(currentState, target)
        if (!triggerDraft) {
          setEditorState((latestState) =>
            canApplyDocumentTargetMoveResolution(latestState, {
              requestKey,
              workspace,
              previousRange
            })
              ? applyDocumentTextInput(latestState, '<')
              : latestState
          )
          return
        }

        openSourceLensDraft(triggerDraft)
      })
      .catch(() => {
        setEditorState((currentState) =>
          canApplyDocumentTargetMoveResolution(currentState, {
            requestKey,
            workspace,
            previousRange
          })
            ? applyDocumentTextInput(currentState, '<')
            : currentState
        )
      })
  }

  function handleDocumentKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.defaultPrevented || isNativeCompositionKeyEvent(event)) {
      return
    }

    if (isSourceLensKeyboardEventTarget(event)) {
      return
    }

    if (isUndoShortcut(event)) {
      event.preventDefault()
      setEditorState((currentState) => applyEditorHistoryUndo(currentState))
      return
    }

    if (isRedoShortcut(event)) {
      event.preventDefault()
      setEditorState((currentState) => applyEditorHistoryRedo(currentState))
      return
    }

    if (
      isDocumentInsertLineBelowShortcut(event) &&
      sourceSelection
    ) {
      event.preventDefault()
      setEditorState((currentState) => applyDocumentInsertLineBelow(currentState))
      return
    }

    if (isExpandSelectionShortcut(event)) {
      event.preventDefault()
      handleExpandSelection()
      return
    }

    if (isShrinkSelectionShortcut(event)) {
      event.preventDefault()
      handleShrinkSelection()
      return
    }

    if (isDocumentBoundaryMoveShortcut(event) && sourceSelection) {
      event.preventDefault()
      const direction = createDocumentArrowDirection(event.key)
      if (event.shiftKey) {
        setEditorState((currentState) =>
          applyDocumentSelectionMove(currentState, direction, 'word')
        )
        return
      }

      resolveDocumentTargetMove(direction, 'word')
      return
    }

    if (
      isPendingAnchoredSourceLensTriggerKey(event.key) &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !sourceLensDraft
    ) {
      event.preventDefault()
      const triggerDraft = createSourceLensTriggerDraftForKey(editorState, event.key)
      if (triggerDraft) {
        openSourceLensDraft(triggerDraft)
        return
      }

      requestAnchoredSourceLensTrigger(event.key)
      return
    }

    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !sourceSelection
    ) {
      return
    }

    if (
      event.key === '<' &&
      !sourceLensDraft
    ) {
      const triggerDraft = createLabelTriggerSourceLensDraft(editorState)
      if (triggerDraft) {
        event.preventDefault()
        openSourceLensDraft(triggerDraft)
        return
      }

      event.preventDefault()
      resolveLabelAttachTrigger()
      return
    }

    if (event.key === 'Backspace') {
      event.preventDefault()
      resolveDocumentDeletion('backspace')
      return
    }

    if (event.key === 'Delete') {
      event.preventDefault()
      resolveDocumentDeletion('delete')
      return
    }

    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.shiftKey) {
        setEditorState((currentState) => applyDocumentTextInput(currentState, '\n'))
        return
      }

      if (!sourceLensDraft) {
        const documentTargetDraft = createDocumentTargetSourceLensDraft(editorState)
        if (documentTargetDraft) {
          setSourceLensDraft(createLanguageVersionedSourceLensDraft(documentTargetDraft))
          return
        }
      }

      if (
        shouldOpenDocumentSelectionLensOnEnter(editorState) &&
        !sourceLensDraft
      ) {
        if (canOpenSourceLens) {
          handleOpenSourceLens()
        }
        return
      }

      setEditorState((currentState) => applyDocumentTextInput(currentState, '\n'))
      return
    }

    if (isDocumentArrowKey(event.key)) {
      event.preventDefault()
      const direction = createDocumentArrowDirection(event.key)
      if (event.shiftKey) {
        setEditorState((currentState) =>
          applyDocumentSelectionMove(currentState, direction)
        )
        return
      }

      resolveDocumentTargetMove(direction)
      return
    }

    if (event.key.length === 1) {
      event.preventDefault()
      setEditorState((currentState) => applyDocumentTextInput(currentState, event.key))
    }
  }

  function handleActivateDocumentSurface(): void {
    setEditorState((currentState) => activateDocumentEditingSurface(currentState))
  }

  function handleActivateSourceSurface(): void {
    setEditorState((currentState) => activateSourceEditingSurface(currentState))
  }

  function handleRequestOpenItem(): Promise<'file' | 'workspace' | null> {
    if (!workspacePersistence) {
      return Promise.resolve(null)
    }

    return workspacePersistence
      .openWorkspaceItem()
      .then((result) => {
        if (result) {
          applyPersistedWorkspaceOpenResult(result)
          return result.recentEntry.kind === 'workspace' ? 'workspace' : 'file'
        }
        return null
      })
      .catch((error) => {
        console.error('Open workspace item failed', error)
        return null
      })
  }

  function handleCreateDraftWorkspace(): void {
    const now = Date.now()
    applyPersistedWorkspaceOpenResult(
      createDraftWorkspaceOpenResult({
        source: '',
        now
      })
    )
  }

  function handleOpenRecentEntry(entry: PersistedRecentEntry): void {
    if (!workspacePersistence) {
      return
    }

    void workspacePersistence
      .openRecentEntry(entry)
      .then((result) => {
        if (result) {
          applyPersistedWorkspaceOpenResult(result)
        }
      })
      .catch((error) => console.error('Open recent workspace failed', error))
  }

  function handleDeleteRecentEntry(entry: WorkspaceSidebarRecentEntry): void {
    const removedEntryId = createPersistedRecentEntryId(entry)
    removedRecentEntryIdsRef.current.add(removedEntryId)
    const nextRecentEntries = removePersistedRecentEntry(
      workspaceRecentEntriesRef.current,
      entry
    )
    workspaceRecentEntriesRef.current = nextRecentEntries
    setWorkspaceRecentEntries(nextRecentEntries)

    if (workspacePersistence) {
      void workspacePersistence
        .deleteRecentEntry(entry)
        .catch((error) => console.error('Delete recent workspace failed', error))
    }

    if (entry.isActive) {
      openNextRecentEntryOrEmptyDraft(
        selectNextPersistedRecentEntryAfterRemoval(workspaceRecentEntriesRef.current, entry)
      )
    }
  }

  function openNextRecentEntryOrEmptyDraft(nextEntry: PersistedRecentEntry | null): void {
    if (!nextEntry || !workspacePersistence) {
      openEmptyDraftWorkspace()
      return
    }

    void workspacePersistence
      .openRecentEntry(nextEntry)
      .then((result) => {
        if (result) {
          applyPersistedWorkspaceOpenResult(result)
          return
        }

        openEmptyDraftWorkspace()
      })
      .catch((error) => {
        console.error('Open next recent workspace failed', error)
        openEmptyDraftWorkspace()
      })
  }

  function openEmptyDraftWorkspace(): void {
    applyPersistedWorkspaceOpenResult(
      createDraftWorkspaceOpenResult({
        source: '',
        now: Date.now()
      })
    )
  }

  function applyPersistedWorkspaceOpenResult(result: PersistedWorkspaceOpenResult): void {
    removedRecentEntryIdsRef.current.delete(createPersistedRecentEntryId(result.recentEntry))
    if (isBrowsingWorkspaceOpenResult(result)) {
      const nextRecentEntries = mergePersistedRecentEntries([
        result.recentEntry,
        ...workspaceRecentEntriesRef.current
      ])
      workspaceRecentEntriesRef.current = nextRecentEntries
      setWorkspaceRecentEntries(nextRecentEntries)
      setBrowsingWorkspaceRecord(result.workspace)
      return
    }

    setBrowsingWorkspaceRecord(null)
    const applied = applyPersistedWorkspaceOpenResultToState({
      result,
      currentState: editorStateRef.current,
      recentEntries: workspaceRecentEntriesRef.current,
      sidebarCollapsed: isWorkspaceSidebarCollapsed,
      hasDocumentIntelligence: Boolean(documentIntelligence)
    })

    setWorkspaceRecentEntries(applied.recentEntries)
    setEditorState(applied.state)
  }

  function handleSwitchWorkspaceMainFile(filePath: string): void {
    if (browsingWorkspaceRecord?.files[filePath]) {
      applyPersistedWorkspaceOpenResult(
        createWorkspaceMainFileOpenResult({
          workspace: browsingWorkspaceRecord,
          filePath,
          now: Date.now()
        })
      )
      return
    }

    setEditorState((currentState) => switchEditorWorkspaceMainFile(currentState, filePath))
  }

  function handleOpenWorkspaceSourceFile(filePath: string): void {
    if (browsingWorkspaceRecord?.files[filePath]) {
      setBrowsingWorkspaceRecord({
        ...browsingWorkspaceRecord,
        activeSourceFilePath: filePath
      })
      return
    }

    setEditorState((currentState) => openEditorSourceFile(currentState, filePath))
  }

  function handleExpandSelection(): void {
    if (!documentIntelligence || !editorState.selectedSourceRange) {
      return
    }

    const workspace = editorState.workspace
    const selectedRange = editorState.selectedSourceRange

    void documentIntelligence
      .selectionLadderForSourceRange({
        workspace,
        filePath: selectedRange.filePath,
        startOffset: selectedRange.start.offset,
        endOffset: selectedRange.end.offset
      })
      .then((ranges) => {
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== workspace.sourceRevision ||
            !isSameSourceRange(currentState.selectedSourceRange, selectedRange)
          ) {
            return currentState
          }

          const nextRange = pickNextSelectionLadderRange(selectedRange, ranges)
          return nextRange ? applySelectionLadderExpansion(currentState, nextRange) : currentState
        })
      })
      .catch(() => undefined)
  }

  function handleShrinkSelection(): void {
    setEditorState((currentState) => applySelectionLadderShrink(currentState))
  }

  function handleOpenSourceLens(): void {
    const documentTargetDraft = createDocumentTargetSourceLensDraft(editorState)
    if (documentTargetDraft) {
      setSourceLensDraft(createLanguageVersionedSourceLensDraft(documentTargetDraft))
      return
    }

    if (
      !editorState.selectedSourceRange ||
      !selectedWorkspaceSourceText ||
      editorState.selectedRenderedSelectionBoxes.length === 0
    ) {
      return
    }

    setSourceLensDraft({
      range: editorState.selectedSourceRange,
      value: selectedWorkspaceSourceText,
      originalValue: selectedWorkspaceSourceText,
      anchorBoxes: editorState.selectedRenderedSelectionBoxes.map((box) => ({ ...box })),
      sourceRevision: editorState.workspace.sourceRevision,
      languageVersion: 1
    })
  }

  function handleChangeSourceLensDraft(value: string): void {
    const draft = sourceLensDraftRef.current
    if (!draft) {
      return
    }

    const nextDraft = {
      ...draft,
      value,
      languageVersion: (draft.languageVersion ?? 1) + 1
    }
    sourceLensDraftRef.current = nextDraft
    setSourceLensDraft(nextDraft)
    setEditorState((currentState) =>
      applySourceLensPreviewDraft(currentState, {
        range: nextDraft.range,
        replacement: createSourceLensDraftReplacement(nextDraft)
      })
    )
  }

  function handleCommitSourceLens(exitDirection?: DocumentArrowDirection): void {
    const draft = sourceLensDraftRef.current
    if (!draft) {
      return
    }

    scheduleDocumentTargetSourceLensExitMove(
      exitDirection ?? sourceLensExitMoveDirectionRef.current ?? 'down'
    )

    if (draft.value === draft.originalValue) {
      closedSourceLensCommitTargetRef.current = null
      setEditorState((currentState) => restoreSourceLensAnchorSelection(currentState))
      sourceLensDraftRef.current = null
      setSourceLensDraft(null)
      requestSourceLensFocusReturn()
      return
    }

    if (
      !canCommitSourceLensDraftValue({
        draft,
        hasSuccessfulPreviewDraft: hasSuccessfulSourceLensPreviewDraftForValue({
          state: editorStateRef.current,
          draft
        })
      })
    ) {
      return
    }

    const replacement = createSourceLensDraftReplacement(draft)
    closedSourceLensCommitTargetRef.current = createClosedSourceLensCommitTarget({
      draft,
      replacement,
      sourceRevision: editorStateRef.current.workspace.sourceRevision + 1
    })
    setEditorState((currentState) => {
      const draftedState = applySourceLensPreviewDraft(currentState, {
        range: draft.range,
        replacement
      })

      return commitSourceLensPreviewDraft(draftedState)
    })
    sourceLensDraftRef.current = null
    setSourceLensDraft(null)
    requestSourceLensFocusReturn()
  }

  function handleCancelSourceLens(): void {
    setEditorState((currentState) => restoreSourceLensAnchorSelection(currentState))
    sourceLensDraftRef.current = null
    setSourceLensDraft(null)
    setSourceLensPendingFinish(false)
    requestSourceLensFocusReturn()
  }

  function requestSourceLensFinish(direction?: DocumentArrowDirection): void {
    const draft = sourceLensDraftRef.current
    if (!draft) {
      return
    }

    const exitDirection = direction ?? 'down'

    if (
      canCommitSourceLensDraftValue({
        draft,
        hasSuccessfulPreviewDraft: hasSuccessfulSourceLensPreviewDraftForValue({
          state: editorStateRef.current,
          draft
        })
      })
    ) {
      handleCommitSourceLens(direction)
      return
    }

    if (
      shouldPreviewSourceLensDraftBeforeFinish({
        draft,
        hasPreviewDraft: hasSourceLensPreviewDraft
      })
    ) {
      scheduleDocumentTargetSourceLensExitMove(exitDirection)
      setEditorState((currentState) =>
        applySourceLensPreviewDraft(currentState, {
          range: draft.range,
          replacement: createSourceLensDraftReplacement(draft)
        })
      )
      setSourceLensPendingFinish(true)
      return
    }

    if (sourceLensError) {
      scheduleDocumentTargetSourceLensExitMove(exitDirection)
      handleCancelSourceLens()
      return
    }

    scheduleDocumentTargetSourceLensExitMove(exitDirection)
    setSourceLensPendingFinish(true)
  }

  function scheduleDocumentTargetSourceLensExitMove(direction?: DocumentArrowDirection): void {
    if (!direction || !shouldUseDocumentTargetSourceLensExitMove(sourceLensDraft?.triggerKind)) {
      return
    }

    sourceLensExitMoveDirectionRef.current = direction
  }

  function requestSourceLensFocusReturn(): void {
    setSourceLensFocusReturnRequest((request) => request + 1)
  }

  function restoreSourceLensAnchorSelection(currentState: EditorState): EditorState {
    const cancelledState = cancelSourceLensPreviewDraft(currentState)
    if (!sourceLensDraft || sourceLensDraft.triggerKind) {
      return cancelledState
    }

    const restoredRangeState = applySelectedSourceRange(cancelledState, sourceLensDraft.range)
    return applySelectedRenderedSelectionBoxes(restoredRangeState, sourceLensDraft.anchorBoxes)
  }

  function handleDocumentPaste(event: ReactClipboardEvent<HTMLElement>): void {
    if (!sourceSelection) {
      return
    }

    const text = event.clipboardData.getData('text/plain')
    if (!text) {
      return
    }

    event.preventDefault()
    setEditorState((currentState) => applyDocumentPaste(currentState, text))
  }

  function handleDocumentCopy(event: ReactClipboardEvent<HTMLElement>): void {
    const text = createSelectedSourceText({
      source: editorState.source,
      mainFilePath: editorState.workspace.mainFilePath,
      selectedSourceRange: editorState.selectedSourceRange
    })
    if (!text) {
      return
    }

    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
  }

  function handleDocumentCut(event: ReactClipboardEvent<HTMLElement>): void {
    const text = createSelectedSourceText({
      source: editorState.source,
      mainFilePath: editorState.workspace.mainFilePath,
      selectedSourceRange: editorState.selectedSourceRange
    })
    if (!text) {
      return
    }

    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
    setEditorState((currentState) => applyDocumentCut(currentState))
  }

  function handleDocumentCompositionStart(): void {
    documentCompositionActiveRef.current = true
    documentCompositionCommitTextRef.current = null
    documentCompositionJustEndedRef.current = false
  }

  function handleDocumentCompositionEnd(
    event: ReactCompositionEvent<HTMLElement>
  ): void {
    const text = extractDocumentCompositionEndText(event)
    documentCompositionActiveRef.current = false
    documentCompositionJustEndedRef.current = true
    if (!text) {
      documentCompositionCommitTextRef.current = null
      setEditorState((currentState) => applyDocumentCompositionCancel(currentState))
      return
    }

    documentCompositionCommitTextRef.current = text
    setEditorState((currentState) => applyDocumentCompositionCommit(currentState, text))
  }

  function handleDocumentInputBridgeInput(
    event: ReactFormEvent<HTMLTextAreaElement>
  ): void {
    const nativeEvent = event.nativeEvent as InputEvent
    if (nativeEvent.isComposing) {
      const text = extractDocumentInputBridgeText(event)
      setEditorState((currentState) => applyDocumentCompositionPreview(currentState, text))
      return
    }

    const resolution = resolveDocumentInputBridgeNonComposingInput({
      inputType: typeof nativeEvent.inputType === 'string' ? nativeEvent.inputType : '',
      eventData: typeof nativeEvent.data === 'string' ? nativeEvent.data : '',
      currentValue: event.currentTarget.value,
      compositionActive: documentCompositionActiveRef.current,
      compositionJustEnded: documentCompositionJustEndedRef.current,
      compositionCommitText: documentCompositionCommitTextRef.current,
      hasSourceSelection: Boolean(sourceSelection)
    })

    if (resolution.action === 'ignore-active-composition-input') {
      return
    }

    event.currentTarget.value = ''
    documentCompositionJustEndedRef.current = false
    documentCompositionCommitTextRef.current = null

    const pendingAnchoredTrigger = pendingAnchoredSourceLensTriggerRef.current
    if (
      resolution.action === 'insert-text' &&
      (resolution.text === pendingAnchoredTrigger?.key ||
        isPendingAnchoredSourceLensTriggerKey(resolution.text))
    ) {
      return
    }

    if (resolution.action === 'cancel-composition') {
      setEditorState((currentState) => applyDocumentCompositionCancel(currentState))
      return
    }

    if (
      resolution.action === 'ignore' ||
      resolution.action === 'dedupe-composition-commit'
    ) {
      return
    }

    setEditorState((currentState) => {
      if (resolution.action === 'commit-composition') {
        return applyDocumentCompositionCommit(currentState, resolution.text)
      }

      return applyDocumentTextInput(currentState, resolution.text)
    })
  }

  function handleSourceSelection(
    filePath: string,
    source: string,
    selection: SourceSelection
  ): void {
    setEditorState((currentState) =>
      applySourceEditorSelection(
        currentState,
        createSourceRangeForSelection({
          source,
          mainFilePath: filePath,
          selection
        })
      )
    )
  }

  function handlePreviewPageDragStart({
    pageIndex,
    pagePoint,
    clientPoint,
    shiftKey
  }: PreviewPagePointerPoint): void {
    if (sourceLensDraftRef.current) {
      return
    }

    documentDragRequestIdRef.current += 1
    documentDragLastAppliedRequestIdRef.current = 0
    documentDragAnchorRef.current = {
      pageIndex,
      pagePoint,
      clientPoint,
      shiftKey,
      renderGeneration: editorState.workspace.renderGeneration,
      sourceRevision: editorState.workspace.sourceRevision
    }
  }

  function handlePreviewPageDragMove(point: PreviewPagePointerPoint): void {
    if (sourceLensDraftRef.current || !documentIntelligence) {
      return
    }

    const anchor = documentDragAnchorRef.current
    if (!anchor) {
      return
    }

    const sourceState = editorState
    if (
      sourceState.workspace.renderGeneration !== anchor.renderGeneration ||
      sourceState.workspace.sourceRevision !== anchor.sourceRevision
    ) {
      return
    }

    if (!isDocumentDragPastClickTolerance(anchor, point)) {
      return
    }

    const requestId = ++documentDragRequestIdRef.current
    applyResolvedDocumentDragSelection({
      sourceState,
      anchor,
      point,
      requestId,
      requireActiveDrag: true
    })
  }

  function handlePreviewPageDragEnd(point: PreviewPagePointerPoint): void {
    if (sourceLensDraftRef.current || !documentIntelligence) {
      documentDragAnchorRef.current = null
      return
    }

    const anchor = documentDragAnchorRef.current
    const requestId = ++documentDragRequestIdRef.current
    documentDragAnchorRef.current = null
    const sourceState = editorState
    const pointerEndAction = createDocumentPointerEndAction({
      anchor,
      point,
      currentRenderGeneration: sourceState.workspace.renderGeneration,
      currentSourceRevision: sourceState.workspace.sourceRevision,
      hasSelectedSourceRange: Boolean(sourceState.selectedSourceRange)
    })

    if (pointerEndAction === 'click') {
      handlePreviewPagePoint(point)
      return
    }

    if (pointerEndAction === 'shift-click') {
      handlePreviewPageShiftClick(point)
      return
    }

    if (!anchor || pointerEndAction === 'ignore') {
      return
    }

    applyResolvedDocumentDragSelection({
      sourceState,
      anchor,
      point,
      requestId,
      requireActiveDrag: false
    })
  }

  function applyResolvedDocumentDragSelection({
    sourceState,
    anchor,
    point,
    requestId,
    requireActiveDrag
  }: {
    sourceState: EditorState
    anchor: DocumentDragAnchor
    point: PreviewPagePointerPoint
    requestId: number
    requireActiveDrag: boolean
  }): void {
    void Promise.all([
      resolveSourceRangeForPagePoint(sourceState, anchor),
      resolveSourceRangeForPagePoint(sourceState, point)
    ])
      .then(([anchorRange, focusRange]) => {
        if (!anchorRange || !focusRange) {
          return
        }

        if (
          !canApplyResolvedDocumentDragSelection({
            currentRequestId: documentDragRequestIdRef.current,
            lastAppliedRequestId: documentDragLastAppliedRequestIdRef.current,
            requestId,
            requireActiveDrag,
            hasActiveDrag: Boolean(documentDragAnchorRef.current)
          })
        ) {
          return
        }

        documentDragLastAppliedRequestIdRef.current = requestId
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
          ) {
            return currentState
          }

          const source = currentState.workspace.files[anchorRange.filePath]?.contents
          if (source === undefined) {
            return currentState
          }

          const selectedRange = createSourceRangeBetweenSourceRanges({
            source,
            anchorRange,
            focusRange
          })

          return selectedRange
            ? applyDocumentDragSelection(currentState, {
                selectedSourceRange: selectedRange,
                anchorRange,
                focusRange
              })
            : currentState
        })
      })
      .catch(() => undefined)
  }

  function handlePreviewPageShiftClick(point: PreviewPagePoint): void {
    const sourceState = editorState

    void resolveSourceRangeForPagePoint(sourceState, point)
      .then((focusRange) => {
        if (!focusRange) {
          return
        }

        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision ||
            !currentState.selectedSourceRange
          ) {
            return currentState
          }

          return applyDocumentShiftClickSelection(currentState, focusRange)
        })
      })
      .catch(() => undefined)
  }

  function handlePreviewPageDoubleClick(point: PreviewPagePoint): void {
    const sourceState = editorState

    void resolveSourceRangeForPagePoint(sourceState, point)
      .then((focusRange) => {
        if (!focusRange) {
          return
        }

        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
          ) {
            return currentState
          }

          return applyDocumentDoubleClickSelection(currentState, focusRange)
        })
      })
      .catch(() => undefined)
  }

  function handlePreviewPagePoint(point: PreviewPagePoint): void {
    if (sourceLensDraftRef.current) {
      return
    }

    const sourceState = editorState

    void resolveSourceRangeForPagePoint(sourceState, point)
      .then((range) => {
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
          ) {
            return currentState
          }

          if (!range) {
            return applyDocumentProviderMissPlaceholderAnchor(currentState)
          }

          return applySelectedSourceRange(currentState, range)
        })
      })
      .catch(() => undefined)
  }

  function resolveSourceRangeForPagePoint(
    sourceState: EditorState,
    point: PreviewPagePoint
  ): Promise<SourceRange | null> {
    if (!documentIntelligence) {
      return Promise.resolve(null)
    }

    const hit = createRenderedHitForPagePoint(sourceState, {
      pageIndex: point.pageIndex,
      pagePoint: point.pagePoint
    })

    return resolveHitWithProvider({
      provider: {
        resolveSourceRangeForHit(providerHit) {
          return documentIntelligence.resolveSourceRangeForHit({
            workspace: sourceState.workspace,
            hit: providerHit
          })
        }
      },
      hit,
      currentRenderGeneration: sourceState.preview.snapshot.renderGeneration,
      currentSourceRevision: sourceState.preview.snapshot.sourceRevision
    }).then((resolution) => (resolution.status === 'resolved' ? resolution.range : null))
  }
}

function isSameSourceRange(
  left: EditorState['selectedSourceRange'],
  right: NonNullable<EditorState['selectedSourceRange']>
): boolean {
  return (
    left?.filePath === right.filePath &&
    left.start.offset === right.start.offset &&
    left.end.offset === right.end.offset
  )
}

function createEmptyDocumentStartSourceRange(state: EditorState): SourceRange | null {
  if (state.source.length > 0) {
    return null
  }

  const path = state.workspace.mainFilePath
  return {
    filePath: path,
    start: { path, offset: 0, line: 0, column: 0 },
    end: { path, offset: 0, line: 0, column: 0 }
  }
}

function extractDocumentInputBridgeText(
  event: ReactCompositionEvent<HTMLElement> | ReactFormEvent<HTMLTextAreaElement>,
  { preferEventData = false }: { preferEventData?: boolean } = {}
): string {
  const nativeEvent = event.nativeEvent as InputEvent | CompositionEvent
  const eventData = typeof nativeEvent.data === 'string' ? nativeEvent.data : ''
  const currentValue =
    event.currentTarget instanceof HTMLTextAreaElement ? event.currentTarget.value : ''

  if (preferEventData && eventData) {
    return eventData
  }

  return currentValue || eventData
}

function extractDocumentCompositionEndText(event: ReactCompositionEvent<HTMLElement>): string {
  const nativeEvent = event.nativeEvent as CompositionEvent
  return typeof nativeEvent.data === 'string' ? nativeEvent.data : ''
}

function isNativeCompositionKeyEvent(event: KeyboardEvent<HTMLElement>): boolean {
  const nativeEvent = event.nativeEvent as globalThis.KeyboardEvent
  return event.nativeEvent.isComposing || nativeEvent.keyCode === 229
}

function isSourceLensKeyboardEventTarget(event: KeyboardEvent<HTMLElement>): boolean {
  return (
    event.target instanceof Element &&
    Boolean(event.target.closest('[data-testid="source-lens"]'))
  )
}

function isUndoShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  return isPrimaryModifier(event) && !event.shiftKey && event.key.toLowerCase() === 'z'
}

function isRedoShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  const key = event.key.toLowerCase()
  return (
    (isPrimaryModifier(event) && event.shiftKey && key === 'z') ||
    (event.ctrlKey && !event.metaKey && !event.shiftKey && key === 'y')
  )
}

function isExpandSelectionShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  return event.shiftKey && isPrimaryModifier(event) && event.key === 'ArrowUp'
}

function isShrinkSelectionShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  return event.shiftKey && isPrimaryModifier(event) && event.key === 'ArrowDown'
}

function isDocumentBoundaryMoveShortcut(
  event: KeyboardEvent<HTMLElement>
): event is KeyboardEvent<HTMLElement> & { key: 'ArrowLeft' | 'ArrowRight' } {
  return (
    isPrimaryModifier(event) &&
    (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
  )
}

function isDocumentInsertLineBelowShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  return (
    event.metaKey &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    event.key === 'Enter'
  )
}

function isDocumentArrowKey(
  key: string
): key is 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' {
  return key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown'
}

function createDocumentArrowDirection(
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
): DocumentArrowDirection {
  return key === 'ArrowLeft'
    ? 'left'
    : key === 'ArrowRight'
      ? 'right'
      : key === 'ArrowUp'
        ? 'up'
        : 'down'
}

function isPrimaryModifier(event: KeyboardEvent<HTMLElement>): boolean {
  return !event.altKey && (event.metaKey || event.ctrlKey)
}

function pickNextSelectionLadderRange(
  currentRange: SourceRange,
  ranges: SourceRange[]
): SourceRange | null {
  return ranges.find((range) => isStrictlyLargerSourceRange(range, currentRange)) ?? null
}

function isStrictlyLargerSourceRange(candidate: SourceRange, current: SourceRange): boolean {
  if (candidate.filePath !== current.filePath) {
    return false
  }

  const candidateStart = Math.min(candidate.start.offset, candidate.end.offset)
  const candidateEnd = Math.max(candidate.start.offset, candidate.end.offset)
  const currentStart = Math.min(current.start.offset, current.end.offset)
  const currentEnd = Math.max(current.start.offset, current.end.offset)

  return (
    candidateStart <= currentStart &&
    currentEnd <= candidateEnd &&
    (candidateStart < currentStart || currentEnd < candidateEnd)
  )
}

function createDocumentInputBridgeStyle({
  selectedRenderedPositions,
  pageIndex,
  pageSize
}: {
  selectedRenderedPositions: EditorState['selectedRenderedPositions']
  pageIndex: number
  pageSize: { width: number; height: number }
}): ReactCSSProperties | undefined {
  const selectedRenderedPosition = selectedRenderedPositions[0]
  if (!selectedRenderedPosition || selectedRenderedPosition.pageIndex !== pageIndex) {
    return undefined
  }

  const overlayBox = createPageOverlayCaretBox({
    position: selectedRenderedPosition,
    pageSize
  })

  return {
    height: `${overlayBox.heightPercent}%`,
    left: `${overlayBox.leftPercent}%`,
    top: `${overlayBox.topPercent}%`
  }
}

function createDocumentInputBridgePlacement({
  selectedRenderedPositions,
  svgPages
}: {
  selectedRenderedPositions: EditorState['selectedRenderedPositions']
  svgPages: EditorState['preview']['svgPages']
}): DocumentInputBridgePlacement | null {
  const selectedRenderedPosition = selectedRenderedPositions[0]
  if (!selectedRenderedPosition) {
    return null
  }

  const page = svgPages.find(
    (candidate) => candidate.pageIndex === selectedRenderedPosition.pageIndex
  )
  if (!page) {
    return null
  }

  const style = createDocumentInputBridgeStyle({
    selectedRenderedPositions,
    pageIndex: selectedRenderedPosition.pageIndex,
    pageSize: page.pageSize
  })

  return style ? { pageIndex: selectedRenderedPosition.pageIndex, style } : null
}

interface TypstPreviewDocumentSize {
  width: number
  height: number
}

function createTypstPreviewDocumentSize(
  svgPages: EditorState['preview']['svgPages']
): TypstPreviewDocumentSize | null {
  if (svgPages.length === 0) {
    return null
  }

  return svgPages.reduce(
    (documentSize, page) => {
      const pageOffset = getRenderedSvgPageOffset(page)

      return {
        width: Math.max(documentSize.width, pageOffset.x + page.pageSize.width, 1),
        height: Math.max(documentSize.height, pageOffset.y + page.pageSize.height, 1)
      }
    },
    { width: 1, height: 1 }
  )
}

function createTypstPreviewStackStyle(
  documentSize: TypstPreviewDocumentSize | null
): ReactCSSProperties | undefined {
  return documentSize
    ? { aspectRatio: `${documentSize.width} / ${documentSize.height}` }
    : undefined
}

function createTypstPageOverlayStyle({
  page,
  documentSize
}: {
  page: EditorState['preview']['svgPages'][number]
  documentSize: TypstPreviewDocumentSize
}): ReactCSSProperties {
  const pageOffset = getRenderedSvgPageOffset(page)

  return {
    height: `${(page.pageSize.height / documentSize.height) * 100}%`,
    left: `${(pageOffset.x / documentSize.width) * 100}%`,
    top: `${(pageOffset.y / documentSize.height) * 100}%`,
    width: `${(page.pageSize.width / documentSize.width) * 100}%`
  }
}

function createSourceLensAvoidanceBoxes({
  anchorPage,
  boxes,
  pages
}: {
  anchorPage: EditorState['preview']['svgPages'][number]
  boxes: EditorState['selectedRenderedSelectionBoxes']
  pages: EditorState['preview']['svgPages']
}): EditorState['selectedRenderedSelectionBoxes'] {
  const anchorPageOffset = getRenderedSvgPageOffset(anchorPage)

  return boxes.flatMap((box) => {
    const boxPage = pages.find((page) => page.pageIndex === box.pageIndex)
    if (!boxPage) {
      return []
    }

    const boxPageOffset = getRenderedSvgPageOffset(boxPage)
    return [
      {
        ...box,
        pageIndex: anchorPage.pageIndex,
        x: box.x + boxPageOffset.x - anchorPageOffset.x,
        y: box.y + boxPageOffset.y - anchorPageOffset.y
      }
    ]
  })
}

function getRenderedSvgPageOffset(
  page: Pick<EditorState['preview']['svgPages'][number], 'pageOffset'>
): { x: number; y: number } {
  return page.pageOffset ? { ...page.pageOffset } : { x: 0, y: 0 }
}

function createIncrementalSvgRenderStateResult(
  result: IncrementalSvgDomRenderResult
): IncrementalSvgRenderStateResult {
  return {
    sourceRevision: result.sourceRevision,
    pages: result.pages.map((page) => ({
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: { ...page.pageOffset }
    }))
  }
}

interface DocumentInputBridgePlacement {
  pageIndex: number
  style: ReactCSSProperties
}

function WorkspaceNoMainDocumentSurface({
  workspace
}: {
  workspace: PersistedWorkspaceRecord | null
}): JSX.Element {
  const title = workspace ? createPathBasename(workspace.rootPath) : 'Workspace'

  return (
    <section
      className="documentSurface workspaceEmptyDocument"
      aria-label="Workspace without a main file"
      data-testid="workspace-empty-document"
      data-preview-kind="workspace-empty"
      tabIndex={-1}
    >
      <article className="workspaceEmptyState">
        <strong>{title}</strong>
        <span>Double-click a Typst file in Files to set the main file.</span>
      </article>
    </section>
  )
}

function DocumentWhitespaceHintOverlay({
  hint,
  display,
  position,
  pageSize
}: {
  hint: DocumentWhitespaceHint
  display: ActiveWhitespaceHintDisplay
  position: EditorState['selectedRenderedPositions'][number]
  pageSize: { width: number; height: number }
}): JSX.Element {
  const overlayBox = createPageOverlayCaretBox({ position, pageSize })
  const className = [
    'sourceWhitespaceHint',
    display === 'color' ? 'sourceWhitespaceHintColor' : 'sourceWhitespaceHintSymbol',
    hint.kind === 'spaces'
      ? 'sourceWhitespaceHintSpaces'
      : 'sourceWhitespaceHintBlankLines'
  ].join(' ')

  return (
    <span
      aria-hidden="true"
      className={className}
      data-testid="source-whitespace-hint"
      style={{
        left: `${overlayBox.leftPercent}%`,
        top: `${overlayBox.topPercent}%`
      }}
    >
      {display === 'color' ? hint.count : hint.label}
    </span>
  )
}

function PreviewPane({
  lines,
  svgPages,
  documentWhitespaceHint,
  whitespaceHintDisplay,
  selectedRenderedPositions,
  selectedRenderedSelectionBoxes,
  sourceLensDraft,
  documentFocusRequest = 0,
  canCommitSourceLensDraft,
  canOpenSourceLens,
  sourceLensLanguageContext,
  isSourceLensLanguageServiceDocumentSynced,
  sourceEditorLanguageServiceSession,
  sourceEditorDiagnosticMarkers,
  previewKind,
  compileStatus,
  compileError,
  incrementalSvgRenderJob,
  onIncrementalSvgRenderResult,
  onIncrementalSvgRenderError,
  onIncrementalSvgRendererReset,
  onPagePoint,
  onPageDragStart,
  onPageDragMove,
  onPageDragEnd,
  onPageDoubleClick,
  onKeyDown,
  onCopy,
  onCut,
  onPaste,
  onCompositionStart,
  onCompositionEnd,
  onInput,
  onActivateDocumentSurface,
  onOpenSourceLens,
  onChangeSourceLensDraft,
  onCommitSourceLens,
  onCancelSourceLens,
  onRequestSourceLensFinish
}: {
  lines: string[]
  svgPages: EditorState['preview']['svgPages']
  documentWhitespaceHint: DocumentWhitespaceHint | null
  whitespaceHintDisplay: ActiveWhitespaceHintDisplay | null
  selectedRenderedPositions: EditorState['selectedRenderedPositions']
  selectedRenderedSelectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  sourceLensDraft: SourceLensDraft | null
  documentFocusRequest?: number
  canCommitSourceLensDraft: boolean
  canOpenSourceLens: boolean
  sourceLensLanguageContext: SourceLensLanguageContext | null
  isSourceLensLanguageServiceDocumentSynced: boolean
  sourceEditorLanguageServiceSession: SourceEditorLanguageServiceSession | null
  sourceEditorDiagnosticMarkers: SourceEditorDiagnosticMarker[]
  previewKind: EditorState['preview']['kind']
  compileStatus: EditorState['compileStatus']
  compileError: string | null
  incrementalSvgRenderJob?: IncrementalSvgRenderJob | null
  onIncrementalSvgRenderResult?: (
    request: EditorCompileQueueRequest,
    result: IncrementalSvgRenderStateResult
  ) => void
  onIncrementalSvgRenderError?: (
    request: EditorCompileQueueRequest,
    error: unknown
  ) => void
  onIncrementalSvgRendererReset?: () => void
  onPagePoint?: (hit: PreviewPagePoint) => void
  onPageDragStart?: (hit: PreviewPagePointerPoint) => void
  onPageDragMove?: (hit: PreviewPagePointerPoint) => void
  onPageDragEnd?: (hit: PreviewPagePointerPoint) => void
  onPageDoubleClick?: (hit: PreviewPagePoint) => void
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void
  onCopy?: (event: ReactClipboardEvent<HTMLElement>) => void
  onCut?: (event: ReactClipboardEvent<HTMLElement>) => void
  onPaste?: (event: ReactClipboardEvent<HTMLElement>) => void
  onCompositionStart?: (event: ReactCompositionEvent<HTMLElement>) => void
  onCompositionEnd?: (event: ReactCompositionEvent<HTMLElement>) => void
  onInput?: (event: ReactFormEvent<HTMLTextAreaElement>) => void
  onActivateDocumentSurface?: () => void
  onOpenSourceLens?: () => void
  onChangeSourceLensDraft?: (value: string) => void
  onCommitSourceLens?: () => void
  onCancelSourceLens?: () => void
  onRequestSourceLensFinish?: (direction?: DocumentArrowDirection) => void
}): JSX.Element {
  const documentSurfaceRef = useRef<HTMLElement>(null)
  const incrementalSvgRootRef = useRef<HTMLDivElement>(null)
  const incrementalSvgRendererRef = useRef<IncrementalSvgDomRenderer | null>(null)
  const incrementalSvgRenderJobKeyRef = useRef<string | null>(null)
  const incrementalSvgRehydrateRequestKeyRef = useRef<string | null>(null)
  const inputBridgeRef = useRef<HTMLTextAreaElement>(null)
  const inputBridgeCompositionReleaseFrameRef = useRef<number | null>(null)
  const [isInputBridgeComposing, setIsInputBridgeComposing] = useState(false)
  const [compositionInputBridgePlacement, setCompositionInputBridgePlacement] =
    useState<DocumentInputBridgePlacement | null>(null)
  const hasDocumentInputBridge = Boolean(
    onKeyDown || onPaste || onCompositionStart || onCompositionEnd || onInput
  )
  const inputBridgePlacement = createDocumentInputBridgePlacement({
    selectedRenderedPositions,
    svgPages
  })
  const shouldMountIncrementalSvgRoot =
    previewKind === 'typst' || previewKind === 'loading' || Boolean(incrementalSvgRenderJob)
  const activeInputBridgePlacement = isInputBridgeComposing
    ? (compositionInputBridgePlacement ?? inputBridgePlacement)
    : inputBridgePlacement
  const inputBridgePageIndex = activeInputBridgePlacement?.pageIndex
  const hasDocumentSelectionFeedback = selectedRenderedSelectionBoxes.length > 0
  const whitespaceHintPosition =
    sourceLensDraft || !documentWhitespaceHint ? null : (selectedRenderedPositions[0] ?? null)
  const typstPreviewDocumentSize = createTypstPreviewDocumentSize(svgPages)
  const typstPreviewStackStyle = createTypstPreviewStackStyle(typstPreviewDocumentSize)

  const cancelInputBridgeCompositionRelease = (): void => {
    if (inputBridgeCompositionReleaseFrameRef.current !== null) {
      cancelAnimationFrame(inputBridgeCompositionReleaseFrameRef.current)
      inputBridgeCompositionReleaseFrameRef.current = null
    }
  }

  const releaseInputBridgeCompositionPlacement = (): void => {
    cancelInputBridgeCompositionRelease()
    setIsInputBridgeComposing(false)
    setCompositionInputBridgePlacement(null)
  }

  const scheduleInputBridgeCompositionRelease = (): void => {
    cancelInputBridgeCompositionRelease()
    inputBridgeCompositionReleaseFrameRef.current = requestAnimationFrame(() => {
      inputBridgeCompositionReleaseFrameRef.current = null
      setIsInputBridgeComposing(false)
      setCompositionInputBridgePlacement(null)
    })
  }

  const resetIncrementalSvgDomRenderer = ({
    releaseSession = true,
    clearRoot = true
  }: {
    releaseSession?: boolean
    clearRoot?: boolean
  } = {}): void => {
    incrementalSvgRendererRef.current?.dispose({ releaseSession, clearRoot })
    incrementalSvgRendererRef.current = null
    incrementalSvgRenderJobKeyRef.current = null
    incrementalSvgRehydrateRequestKeyRef.current = null
  }

  useEffect(() => {
    return () => {
      cancelInputBridgeCompositionRelease()
      resetIncrementalSvgDomRenderer()
    }
  }, [])

  useEffect(() => {
    if (
      !incrementalSvgRenderJob ||
      !onIncrementalSvgRenderResult ||
      !onIncrementalSvgRenderError
    ) {
      return
    }

    const rootElement = incrementalSvgRootRef.current
    if (!rootElement) {
      return
    }

    if (
      !incrementalSvgRendererRef.current &&
      incrementalSvgRenderJob.frame.frameKind !== 'new'
    ) {
      onIncrementalSvgRendererReset?.()
      return
    }

    const jobKey = `${incrementalSvgRenderJob.request.queueKey}:${incrementalSvgRenderJob.frame.sourceRevision}:${incrementalSvgRenderJob.frame.frameKind}`
    if (incrementalSvgRenderJobKeyRef.current === jobKey) {
      return
    }

    let cancelled = false
    const applyFrame = async (): Promise<void> => {
      const renderer =
        incrementalSvgRendererRef.current ??
        (await createIncrementalSvgDomRenderer({ rootElement }))
      incrementalSvgRendererRef.current = renderer
      const renderResult = await renderer.applyFrame(incrementalSvgRenderJob.frame)
      if (cancelled) {
        return
      }

      incrementalSvgRenderJobKeyRef.current = jobKey
      incrementalSvgRehydrateRequestKeyRef.current = null
      onIncrementalSvgRenderResult(
        incrementalSvgRenderJob.request,
        createIncrementalSvgRenderStateResult(renderResult)
      )
    }

    void applyFrame().catch((error) => {
      if (!cancelled) {
        resetIncrementalSvgDomRenderer({ releaseSession: false, clearRoot: false })
        onIncrementalSvgRenderError(incrementalSvgRenderJob.request, error)
      }
    })

    return () => {
      cancelled = true
    }
  }, [
    incrementalSvgRenderJob,
    onIncrementalSvgRenderResult,
    onIncrementalSvgRenderError,
    onIncrementalSvgRendererReset
  ])

  useEffect(() => {
    if (
      previewKind !== 'typst' ||
      incrementalSvgRenderJob ||
      !onIncrementalSvgRendererReset ||
      svgPages.length === 0
    ) {
      return
    }

    const rootElement = incrementalSvgRootRef.current
    if (!rootElement || rootElement.querySelector('svg')) {
      return
    }

    const rehydrateKey = svgPages
      .map(
        (page) =>
          `${page.pageIndex}:${page.pageSize.width}:${page.pageSize.height}`
      )
      .join('|')
    if (incrementalSvgRehydrateRequestKeyRef.current === rehydrateKey) {
      return
    }

    incrementalSvgRehydrateRequestKeyRef.current = rehydrateKey
    onIncrementalSvgRendererReset()
  }, [
    previewKind,
    incrementalSvgRenderJob,
    onIncrementalSvgRendererReset,
    svgPages
  ])

  useLayoutEffect(() => {
    if (previewKind !== 'typst' || !hasDocumentInputBridge) {
      return
    }

    const documentSurface = documentSurfaceRef.current
    if (
      !documentSurface ||
      documentSurface.clientWidth <= 0 ||
      documentSurface.clientHeight <= 0
    ) {
      return
    }

    const targetRects = queryDocumentScrollTargetRects(documentSurface)
    const target = createDocumentScrollTargetFromClientRects({
      viewport: {
        scrollLeft: documentSurface.scrollLeft,
        scrollTop: documentSurface.scrollTop,
        clientWidth: documentSurface.clientWidth,
        clientHeight: documentSurface.clientHeight
      },
      viewportRect: documentSurface.getBoundingClientRect(),
      targetRects
    })
    if (!target) {
      return
    }

    const adjustment = createDocumentScrollAdjustment({
      viewport: {
        scrollLeft: documentSurface.scrollLeft,
        scrollTop: documentSurface.scrollTop,
        clientWidth: documentSurface.clientWidth,
        clientHeight: documentSurface.clientHeight
      },
      target,
      marginPx: DOCUMENT_SCROLL_REVEAL_MARGIN_PX
    })
    if (!adjustment) {
      return
    }

    documentSurface.scrollTo({
      left: adjustment.scrollLeft,
      top: adjustment.scrollTop,
      behavior: 'auto'
    })
  }, [
    previewKind,
    hasDocumentInputBridge,
    sourceLensDraft,
    selectedRenderedPositions,
    selectedRenderedSelectionBoxes
  ])

  useEffect(() => {
    if (!hasDocumentInputBridge) {
      return
    }

    if (!activeInputBridgePlacement) {
      if (!hasDocumentSelectionFeedback) {
        return
      }

      const documentSurface = documentSurfaceRef.current
      if (!documentSurface) {
        return
      }

      const activeElement = document.activeElement
      if (
        documentFocusRequest > 0 ||
        activeElement === document.body ||
        !activeElement ||
        !isInteractiveDocumentControl(activeElement)
      ) {
        documentSurface.focus({ preventScroll: true })
      }
      return
    }

    const inputBridge = inputBridgeRef.current
    if (!inputBridge) {
      return
    }

    const activeElement = document.activeElement
    if (documentFocusRequest > 0) {
      inputBridge.focus({ preventScroll: true })
      return
    }

    if (
      activeElement === inputBridge ||
      activeElement === document.body ||
      !activeElement ||
      !isInteractiveDocumentControl(activeElement)
    ) {
      inputBridge.focus({ preventScroll: true })
    }
  }, [
    hasDocumentInputBridge,
    inputBridgePageIndex,
    hasDocumentSelectionFeedback,
    documentFocusRequest,
    activeInputBridgePlacement?.style.left,
    activeInputBridgePlacement?.style.top,
    activeInputBridgePlacement?.style.height
  ])

  return (
    <section
      className="documentSurface"
      aria-label="Document preview"
      data-testid="document-preview"
      data-preview-kind={previewKind}
      onKeyDown={onKeyDown}
      onCopy={onCopy}
      onCut={onCut}
      onPaste={onPaste}
      onCompositionStart={onCompositionStart}
      onCompositionEnd={onCompositionEnd}
      ref={documentSurfaceRef}
      onPointerDown={(event) => {
        if (isInteractiveDocumentControl(event.target)) {
          return
        }

        onActivateDocumentSurface?.()
        const inputBridge = inputBridgeRef.current
        if (inputBridge) {
          inputBridge.focus({ preventScroll: true })
        } else {
          event.currentTarget.focus({ preventScroll: true })
        }
      }}
      tabIndex={previewKind === 'typst' ? 0 : undefined}
    >
      {shouldMountIncrementalSvgRoot ? (
        <div className="typstPreviewStack" style={typstPreviewStackStyle}>
          {shouldMountIncrementalSvgRoot ? (
            <div
              className="typstIncrementalSvgRoot"
              data-testid="typst-incremental-svg-root"
              ref={incrementalSvgRootRef}
            />
          ) : null}
          {previewKind === 'typst' && typstPreviewDocumentSize
            ? svgPages.map((page) => {
            const overlaySelectionBoxes =
              sourceLensDraft?.anchorBoxes ?? selectedRenderedSelectionBoxes
            const pageSelectionBoxes = overlaySelectionBoxes.filter(
              (box) => box.pageIndex === page.pageIndex
            )
            const sourceLensAnchorBox =
              overlaySelectionBoxes[0]?.pageIndex === page.pageIndex
                ? overlaySelectionBoxes[0]
                : null
            const sourceLensAvoidanceBoxes = sourceLensAnchorBox
              ? createSourceLensAvoidanceBoxes({
                  anchorPage: page,
                  boxes: overlaySelectionBoxes,
                  pages: svgPages
                })
              : []
            const documentInputBridgeStyle =
              activeInputBridgePlacement?.pageIndex === page.pageIndex
                ? activeInputBridgePlacement.style
                : undefined
            const shouldRenderDocumentInputBridge =
              hasDocumentInputBridge && Boolean(documentInputBridgeStyle)
            const typstPageStyle = createTypstPageOverlayStyle({
              page,
              documentSize: typstPreviewDocumentSize
            })

            return (
              <article
                className="typstPage"
                data-page-index={page.pageIndex}
                key={page.pageIndex}
                style={typstPageStyle}
                onPointerDown={(event) => {
                  if (event.button !== 0 || (!onPagePoint && !onPageDragStart)) {
                    return
                  }

                  event.currentTarget.setPointerCapture(event.pointerId)
                  const rect = event.currentTarget.getBoundingClientRect()
                  const pagePoint = createPagePointFromClientPoint({
                    clientPoint: { x: event.clientX, y: event.clientY },
                    pageRect: rect,
                    pageSize: page.pageSize
                  })

                  if (!onPageDragStart) {
                    onPagePoint?.({
                      pageIndex: page.pageIndex,
                      pagePoint
                    })
                    return
                  }

                  onPageDragStart({
                    pageIndex: page.pageIndex,
                    pagePoint,
                    clientPoint: { x: event.clientX, y: event.clientY },
                    shiftKey: event.shiftKey
                  })
                }}
                onPointerMove={(event) => {
                  if ((event.buttons & 1) !== 1 || !onPageDragMove) {
                    return
                  }

                  const rect = event.currentTarget.getBoundingClientRect()
                  const pagePoint = createPagePointFromClientPoint({
                    clientPoint: { x: event.clientX, y: event.clientY },
                    pageRect: rect,
                    pageSize: page.pageSize
                  })

                  onPageDragMove({
                    pageIndex: page.pageIndex,
                    pagePoint,
                    clientPoint: { x: event.clientX, y: event.clientY },
                    shiftKey: event.shiftKey
                  })
                }}
                onPointerUp={(event) => {
                  if (event.button !== 0 || (!onPagePoint && !onPageDragEnd)) {
                    return
                  }

                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    event.currentTarget.releasePointerCapture(event.pointerId)
                  }

                  const rect = event.currentTarget.getBoundingClientRect()
                  const pagePoint = createPagePointFromClientPoint({
                    clientPoint: { x: event.clientX, y: event.clientY },
                    pageRect: rect,
                    pageSize: page.pageSize
                  })

                  if (!onPageDragEnd) {
                    onPagePoint?.({
                      pageIndex: page.pageIndex,
                      pagePoint
                    })
                    return
                  }

                  onPageDragEnd({
                    pageIndex: page.pageIndex,
                    pagePoint,
                    clientPoint: { x: event.clientX, y: event.clientY },
                    shiftKey: event.shiftKey
                  })
                }}
                onDoubleClick={(event: ReactMouseEvent<HTMLElement>) => {
                  if (event.button !== 0 || !onPageDoubleClick) {
                    return
                  }

                  const rect = event.currentTarget.getBoundingClientRect()
                  const pagePoint = createPagePointFromClientPoint({
                    clientPoint: { x: event.clientX, y: event.clientY },
                    pageRect: rect,
                    pageSize: page.pageSize
                  })

                  onPageDoubleClick({
                    pageIndex: page.pageIndex,
                    pagePoint
                  })
                }}
              >
                {shouldRenderDocumentInputBridge ? (
                  <textarea
                    className="documentInputBridge"
                    data-testid="document-input-bridge"
                    data-composing={isInputBridgeComposing ? 'true' : undefined}
                    ref={inputBridgeRef}
                    aria-label="Document text input"
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    style={documentInputBridgeStyle}
                    onKeyDown={(event) => {
                      event.stopPropagation()
                      onKeyDown?.(event)
                    }}
                    onCopy={(event) => {
                      event.stopPropagation()
                      onCopy?.(event)
                    }}
                    onCut={(event) => {
                      event.stopPropagation()
                      onCut?.(event)
                    }}
                    onPaste={(event) => {
                      event.stopPropagation()
                      onPaste?.(event)
                    }}
                    onCompositionStart={(event) => {
                      event.stopPropagation()
                      cancelInputBridgeCompositionRelease()
                      event.currentTarget.value = ''
                      setCompositionInputBridgePlacement(inputBridgePlacement)
                      setIsInputBridgeComposing(true)
                      onCompositionStart?.(event)
                    }}
                    onCompositionEnd={(event) => {
                      event.stopPropagation()
                      scheduleInputBridgeCompositionRelease()
                      onCompositionEnd?.(event)
                    }}
                    onInput={(event) => {
                      event.stopPropagation()
                      const isComposingInput = (event.nativeEvent as InputEvent).isComposing
                      const isCompositionSessionInput =
                        isInputBridgeComposing || isComposingInput
                      onInput?.(event)
                      if (!isCompositionSessionInput) {
                        releaseInputBridgeCompositionPlacement()
                      }
                      if (!onInput && !isCompositionSessionInput) {
                        event.currentTarget.value = ''
                      }
                    }}
                  />
                ) : null}
                {pageSelectionBoxes.map((box, index) => {
                  const overlayBox = createPageOverlaySelectionBox({
                    box,
                    pageSize: page.pageSize
                  })

                  return (
                    <span
                      aria-hidden="true"
                      className="sourceSelectionBox"
                      data-testid="source-selection-box"
                      key={`${box.pageIndex}-${box.x}-${box.y}-${box.width}-${index}`}
                      style={{
                        height: `${overlayBox.heightPercent}%`,
                        left: `${overlayBox.leftPercent}%`,
                        top: `${overlayBox.topPercent}%`,
                        width: `${overlayBox.widthPercent}%`
                      }}
                    />
                  )
                })}
                {canOpenSourceLens &&
                !sourceLensDraft &&
                sourceLensAnchorBox &&
                onOpenSourceLens ? (
                  <SourceLensButton
                    anchorBox={sourceLensAnchorBox}
                    pageSize={page.pageSize}
                    onOpenSourceLens={onOpenSourceLens}
                  />
                ) : null}
                {sourceLensDraft &&
                sourceLensAnchorBox &&
                onChangeSourceLensDraft &&
                onCommitSourceLens &&
                onCancelSourceLens &&
                onRequestSourceLensFinish ? (
                  <SourceLensEditor
                    key={createSourceLensDraftSessionKey(sourceLensDraft)}
                    anchorBox={sourceLensAnchorBox}
                    selectionBoxes={sourceLensAvoidanceBoxes}
                    pageSize={page.pageSize}
                    value={sourceLensDraft.value}
                    initialSelection={sourceLensDraft.initialSelection}
                    triggerKind={sourceLensDraft.triggerKind}
                    canCommit={canCommitSourceLensDraft}
                    languageContext={sourceLensLanguageContext}
                    isLanguageServiceDocumentSynced={
                      isSourceLensLanguageServiceDocumentSynced
                    }
                    languageServiceSession={sourceEditorLanguageServiceSession}
                    diagnosticMarkers={sourceEditorDiagnosticMarkers}
                    onChange={onChangeSourceLensDraft}
                    onCommit={onCommitSourceLens}
                    onCancel={onCancelSourceLens}
                    onRequestFinish={onRequestSourceLensFinish}
                  />
                ) : null}
                {documentWhitespaceHint &&
                whitespaceHintDisplay &&
                whitespaceHintPosition?.pageIndex === page.pageIndex ? (
                  <DocumentWhitespaceHintOverlay
                    hint={documentWhitespaceHint}
                    display={whitespaceHintDisplay}
                    position={whitespaceHintPosition}
                    pageSize={page.pageSize}
                  />
                ) : null}
                {(sourceLensDraft ? [] : selectedRenderedPositions)
                  .filter((position) => position.pageIndex === page.pageIndex)
                  .map((position, index) => {
                    const overlayBox = createPageOverlayCaretBox({
                      position,
                      pageSize: page.pageSize
                    })

                    return (
                      <span
                        aria-hidden="true"
                        className="sourceCaret"
                        data-testid="source-caret"
                        key={`${position.pageIndex}-${position.x}-${position.y}-${index}`}
                        style={{
                          height: `${overlayBox.heightPercent}%`,
                          left: `${overlayBox.leftPercent}%`,
                          top: `${overlayBox.topPercent}%`
                        }}
                      />
                    )
                  })}
              </article>
            )
          })
            : null}
        </div>
      ) : null}
      {previewKind === 'typst' ? null : previewKind === 'loading' ? (
        compileStatus === 'first-render-failed' ? (
          <article
            className="previewFirstRenderError"
            data-testid="preview-first-render-error"
            role="status"
          >
            <strong>Preview failed</strong>
            <span>{compileError ?? 'Typst could not render this document.'}</span>
          </article>
        ) : (
          <article className="previewLoading" data-testid="preview-loading" role="status">
            <div className="previewProgress" role="progressbar" aria-label="Loading">
              <span />
            </div>
            <strong>Loading</strong>
          </article>
        )
      ) : (
        <article className="page">
          {lines.map((line, index) => {
            if (line.startsWith('=')) {
              const depth = line.match(/^=+/)?.[0].length ?? 1
              const text = line.replace(/^=+\s*/, '')
              const Heading = depth > 1 ? 'h2' : 'h1'
              return <Heading key={`${index}-${line}`}>{text}</Heading>
            }

            if (line.startsWith('- ')) {
              return <p key={`${index}-${line}`}>• {line.slice(2)}</p>
            }

            return <p key={`${index}-${line}`}>{line}</p>
          })}
        </article>
      )}
    </section>
  )
}

function isInteractiveDocumentControl(target: EventTarget): boolean {
  return (
    target instanceof Element &&
    Boolean(target.closest('button, input, textarea, select, [contenteditable="true"]'))
  )
}
