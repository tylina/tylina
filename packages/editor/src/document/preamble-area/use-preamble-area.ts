import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  Dispatch,
  KeyboardEvent as ReactKeyboardEvent,
  MutableRefObject,
  SetStateAction
} from 'react'
import type { DocumentTarget, SourceRange } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { MonacoWorkspaceSourceRepository } from '../../editor/source-repository/monaco-workspace-source-repository'
import { projectWorkspaceSourceSnapshot } from '../../editor/source-repository/editor-state-projection'
import type { SourceEditSurfaceRequest } from '../../editor/source-edit-surface'
import { cloneSourceRange, isSameSourceRange } from '../../editor/source-range'
import { DocumentPreambleInputModel } from './input-model'
import {
  activateDocumentEditingSurface,
  activatePreambleEditingSurface,
  applyPreamblePreviewDraft,
  applyPreambleSelection,
  applySelectedSourceRange,
  cancelPreamblePreviewDraft,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createSourceRangeForSelection,
  createWorkspaceProviderInput,
  type DocumentArrowDirection,
  type EditorState,
  type SourceSelection
} from '../../editor/state'
import {
  documentPreambleViewportEndOffset,
  isSourceRangeInsideDocumentPrefix,
  isSourceRangeWithinDocumentPrefixEditingRange,
  shouldOpenDocumentPrefixForBoundaryMove,
  shouldOpenDocumentPrefixForTarget,
  shouldPreambleOwnSourceEdit
} from './model'

interface SuccessfulPreambleDraft {
  source: string
  range: SourceRange
  selection: SourceSelection
}

interface PreambleInitialEdit {
  range: { start: number; end: number }
  replacement: string
  selection: SourceSelection
}

interface PreambleDraftSession {
  id: number
  inputModel: DocumentPreambleInputModel
  rootPath: string
  sourceRevision: number
  filePath: string
  originalSource: string
  originalRange: SourceRange
  draftSource: string
  draftRange: SourceRange
  selection: SourceSelection
  temporaryOpeningSource: string | null
  touched: boolean
  lastSuccessful: SuccessfulPreambleDraft
}

type PendingPreambleOpenAction =
  | { kind: 'selection'; selection: SourceSelection }
  | { kind: 'initial-edit'; initialEdit: PreambleInitialEdit }
  | { kind: 'temporary-opening' }

interface PendingPreambleOpenPrompt {
  range: SourceRange
  originRange: SourceRange
  action: PendingPreambleOpenAction
  acceptsDirectInput: boolean
  rootPath: string
  sourceRevision: number
}

export interface DocumentPreambleAreaController {
  inputModel: DocumentPreambleInputModel | null
  hasSession(): boolean
  hasPendingOpenPrompt(): boolean
  preparePendingOpenInput(): boolean
  insertText(text: string): boolean
  insertPendingOpenText(text: string): boolean
  handleOpenPromptKeyDown(event: ReactKeyboardEvent<HTMLElement>): boolean
  range: SourceRange | null
  pendingOpenPrompt: SourceRange | null
  draftSource: string | null
  sessionId: number | null
  visible: boolean
  focusRequest: number
  documentFocusRequest: number
  toggle(): void
  openForDocumentBoundaryMove(
    candidate: SourceRange,
    direction: DocumentArrowDirection
  ): boolean
  openForDocumentMove(
    candidate: SourceRange,
    target: DocumentTarget | null
  ): boolean
  openForSourceEdit(request: SourceEditSurfaceRequest): boolean
  confirmOpenPrompt(): boolean
  dismissOpenPrompt(): void
  activate(selection: SourceSelection): void
  changeDraft(source: string, endOffset: number, selection: SourceSelection): void
  requestFocus(): void
  exitToDocument(direction: 'right' | 'down'): void
  activateDocument(): void
  cancel(): void
}

export function useDocumentPreambleArea({
  api,
  repository,
  state,
  stateRef,
  setState,
  available,
  automaticEntryEnabled,
  onDocumentExitRequested
}: {
  api: TylinaApi['documentIntelligence'] | undefined
  repository: MonacoWorkspaceSourceRepository
  state: EditorState
  stateRef: MutableRefObject<EditorState>
  setState: Dispatch<SetStateAction<EditorState>>
  available: boolean
  automaticEntryEnabled: boolean
  onDocumentExitRequested?: (direction: 'right' | 'down') => void
}): DocumentPreambleAreaController {
  const [canonicalRange, setCanonicalRange] = useState<SourceRange | null>(null)
  const [session, setSession] = useState<PreambleDraftSession | null>(null)
  const [focusRequest, setFocusRequest] = useState(0)
  const [documentFocusRequest, setDocumentFocusRequest] = useState(0)
  const [pendingFinish, setPendingFinish] = useState(false)
  const [pendingOpenPrompt, setPendingOpenPrompt] =
    useState<PendingPreambleOpenPrompt | null>(null)
  const sessionSequenceRef = useRef(0)
  const canonicalRangeRef = useRef(canonicalRange)
  const sessionRef = useRef(session)
  const pendingOpenPromptRef = useRef(pendingOpenPrompt)
  const pendingDocumentExitDirectionRef = useRef<'right' | 'down' | null>(null)
  const onDocumentExitRequestedRef = useRef(onDocumentExitRequested)
  canonicalRangeRef.current = canonicalRange
  sessionRef.current = session
  pendingOpenPromptRef.current = pendingOpenPrompt
  onDocumentExitRequestedRef.current = onDocumentExitRequested

  const updatePendingOpenPrompt = useCallback((next: PendingPreambleOpenPrompt | null): void => {
    pendingOpenPromptRef.current = next
    setPendingOpenPrompt(next)
  }, [])

  const updateState = useCallback((update: (current: EditorState) => EditorState): void => {
    setState((current) => {
      const next = update(current)
      stateRef.current = next
      return next
    })
  }, [setState, stateRef])

  const closeSession = useCallback((): void => {
    sessionRef.current?.inputModel.dispose()
    sessionRef.current = null
    setSession(null)
    setPendingFinish(false)
    updatePendingOpenPrompt(null)
  }, [updatePendingOpenPrompt])

  const reportPendingDocumentExit = useCallback((): void => {
    const direction = pendingDocumentExitDirectionRef.current
    pendingDocumentExitDirectionRef.current = null
    if (!direction) return
    queueMicrotask(() => onDocumentExitRequestedRef.current?.(direction))
  }, [])

  useEffect(() => () => { sessionRef.current?.inputModel.dispose() }, [])

  const applySession = useCallback((nextSession: PreambleDraftSession): void => {
    sessionRef.current = nextSession
    setSession(nextSession)
    const selectedRange = createSourceRangeForSelection({
      source: nextSession.draftSource,
      mainFilePath: nextSession.filePath,
      selection: normalizedSelection(nextSession.selection)
    })
    updateState((current) => activatePreambleEditingSurface(
      applyPreamblePreviewDraft(current, {
        sessionId: nextSession.id,
        sourceRange: nextSession.draftRange,
        draftSource: nextSession.draftSource,
        selectedSourceRange: selectedRange
      })
    ))
  }, [updateState])

  const discardSession = useCallback((active: PreambleDraftSession): void => {
    const boundary = createSourceRangeForSelection({
      source: active.originalSource,
      mainFilePath: active.filePath,
      selection: {
        start: active.originalRange.end.offset,
        end: active.originalRange.end.offset
      }
    })
    closeSession()
    setDocumentFocusRequest((request) => request + 1)
    updateState((current) => {
      const cancelled = cancelPreamblePreviewDraft(current)
      return activateDocumentEditingSurface(
        boundary ? applySelectedSourceRange(cancelled, boundary) : cancelled
      )
    })
    reportPendingDocumentExit()
  }, [closeSession, reportPendingDocumentExit, updateState])

  const openSession = useCallback((
    prefix: SourceRange,
    options: {
      selection?: SourceSelection
      initialEdit?: PreambleInitialEdit
      temporaryOpening?: boolean
    } = {}
  ): boolean => {
    if (!available) return false
    if (sessionRef.current) {
      setFocusRequest((request) => request + 1)
      return true
    }
    const current = stateRef.current
    const originalSource = current.workspace.files[prefix.filePath]?.contents
    if (originalSource === undefined ||
        prefix.filePath !== current.workspace.mainFilePath ||
        prefix.start.offset !== 0 ||
        prefix.end.offset > originalSource.length ||
        current.workspace.sourceRevision !== repository.getSnapshot().sourceRevision) {
      return false
    }

    let draftSource = originalSource
    let draftEnd = prefix.end.offset
    let selection = options.selection
    let temporaryOpeningSource: string | null = null
    let touched = false
    if (options.initialEdit) {
      const requestSelection = createSelectionForInitialEdit(prefix, options.initialEdit)
      if (!requestSelection) return false
      const editStart = options.initialEdit.range.start
      const editEnd = options.initialEdit.range.end
      draftSource = originalSource.slice(0, editStart) +
        options.initialEdit.replacement + originalSource.slice(editEnd)
      draftEnd += options.initialEdit.replacement.length - (editEnd - editStart)
      selection = {
        start: editStart + options.initialEdit.selection.start,
        end: editStart + options.initialEdit.selection.end
      }
      touched = true
    } else if (options.temporaryOpening && prefix.start.offset === prefix.end.offset &&
        originalSource.length > 0) {
      const insertedText = repository.getModel(prefix.filePath).getEOL()
      draftSource = insertedText + originalSource
      draftEnd = insertedText.length
      selection = { start: 0, end: 0 }
      temporaryOpeningSource = draftSource
    }

    const draftRange = createSourceRangeForSelection({
      source: draftSource,
      mainFilePath: prefix.filePath,
      selection: { start: 0, end: draftEnd }
    })
    if (!draftRange) return false
    const viewportEnd = documentPreambleViewportEndOffset(draftSource, draftEnd)
    const requested = selection ?? { start: viewportEnd, end: viewportEnd }
    const clampedSelection = clampSelection(requested, viewportEnd)
    const id = ++sessionSequenceRef.current
    const nextSession: PreambleDraftSession = {
      id,
      inputModel: new DocumentPreambleInputModel(draftSource, draftEnd, clampedSelection, changeDraft),
      rootPath: current.workspace.rootPath,
      sourceRevision: current.workspace.sourceRevision,
      filePath: prefix.filePath,
      originalSource,
      originalRange: prefix,
      draftSource,
      draftRange,
      selection: clampedSelection,
      temporaryOpeningSource,
      touched,
      lastSuccessful: {
        source: originalSource,
        range: prefix,
        selection: clampSelection(requested, prefix.end.offset)
      }
    }
    updatePendingOpenPrompt(null)
    applySession(nextSession)
    setFocusRequest((request) => request + 1)
    return true
  }, [applySession, available, repository, stateRef, updatePendingOpenPrompt])

  const finishSession = useCallback((): void => {
    const active = sessionRef.current
    if (!active) return
    const successful = !active.touched &&
      active.temporaryOpeningSource === active.draftSource
      ? {
          source: active.originalSource,
          range: active.originalRange,
          selection: { start: active.originalRange.end.offset, end: active.originalRange.end.offset }
        }
      : isCurrentPreambleDraftSuccessful(stateRef.current, active)
        ? {
            source: active.draftSource,
            range: active.draftRange,
            selection: active.selection
          }
        : active.lastSuccessful
    const snapshot = repository.getSnapshot()
    const file = snapshot.files.get(active.filePath)
    if (!file || snapshot.sourceRevision !== active.sourceRevision ||
        file.text.getText() !== active.originalSource) {
      discardSession(active)
      return
    }

    let nextState: EditorState
    let committedSource = active.originalSource
    let committedEnd = active.originalRange.end.offset
    if (successful.source !== active.originalSource) {
      const replacement = successful.source.slice(0, successful.range.end.offset)
      if (successful.source.slice(successful.range.end.offset) !==
          active.originalSource.slice(active.originalRange.end.offset)) {
        discardSession(active)
        return
      }
      const result = repository.applyWorkspaceTextEdit({
        workspaceId: snapshot.id,
        workspaceRevision: snapshot.revision,
        label: 'Edit preamble',
        code: 'tylina.preamble.finish',
        files: [{
          filePath: active.filePath,
          fileVersion: file.version,
          edits: [{
            start: active.originalRange.start.offset,
            end: active.originalRange.end.offset,
            insert: replacement
          }],
          beforeSelections: [{
            anchor: active.originalRange.start.offset,
            head: active.originalRange.end.offset
          }],
          afterSelections: [{ anchor: replacement.length, head: replacement.length }]
        }]
      })
      if (result.status !== 'applied') return
      committedSource = result.snapshot.files.get(active.filePath)?.text.getText() ??
        active.originalSource
      committedEnd = replacement.length
      nextState = projectWorkspaceSourceSnapshot(stateRef.current, result.snapshot)
    } else {
      nextState = cancelPreamblePreviewDraft(stateRef.current)
    }

    const boundary = createSourceRangeForSelection({
      source: committedSource,
      mainFilePath: active.filePath,
      selection: { start: committedEnd, end: committedEnd }
    })
    closeSession()
    setDocumentFocusRequest((request) => request + 1)
    updateState(() => activateDocumentEditingSurface(
      boundary ? applySelectedSourceRange(nextState, boundary) : nextState
    ))
    reportPendingDocumentExit()
  }, [closeSession, discardSession, reportPendingDocumentExit, repository, stateRef, updateState])

  const requestFinish = useCallback((direction?: 'right' | 'down'): void => {
    const active = sessionRef.current
    if (!active) return
    if (direction) pendingDocumentExitDirectionRef.current = direction
    if (!active.touched || isCurrentPreambleDraftSuccessful(stateRef.current, active) ||
        stateRef.current.compileStatus === 'failed') {
      finishSession()
      return
    }
    setPendingFinish(true)
  }, [finishSession, stateRef])

  const cancelSession = useCallback((): void => {
    const active = sessionRef.current
    if (!active) return
    pendingDocumentExitDirectionRef.current = null
    discardSession(active)
  }, [discardSession])

  useEffect(() => {
    const active = sessionRef.current
    if (!active) return
    if (state.workspace.rootPath !== active.rootPath ||
        state.workspace.mainFilePath !== active.filePath ||
        state.workspace.sourceRevision !== active.sourceRevision) {
      cancelSession()
    }
  }, [cancelSession, state.workspace.mainFilePath, state.workspace.rootPath,
    state.workspace.sourceRevision, stateRef])

  useEffect(() => {
    const active = sessionRef.current
    if (!active || !isCurrentPreambleDraftSuccessful(state, active)) return
    if (active.lastSuccessful.source === active.draftSource &&
        active.lastSuccessful.range.end.offset === active.draftRange.end.offset) return
    const next = {
      ...active,
      lastSuccessful: {
        source: active.draftSource,
        range: active.draftRange,
        selection: active.selection
      }
    }
    sessionRef.current = next
    setSession(next)
  }, [state.compileStatus, state.preview.kind, state.preview.snapshot.sourceRevision,
    state.preamblePreview?.draftRevision])

  useLayoutEffect(() => {
    if (!pendingFinish) return
    const active = sessionRef.current
    if (!active) {
      setPendingFinish(false)
      return
    }
    if (isCurrentPreambleDraftSuccessful(state, active) || state.compileStatus === 'failed') {
      finishSession()
    }
  }, [finishSession, pendingFinish, state.compileStatus,
    state.preview.snapshot.sourceRevision, state.preamblePreview?.draftRevision])

  useEffect(() => {
    if (!available && !sessionRef.current) {
      canonicalRangeRef.current = null
      setCanonicalRange(null)
      return
    }
    // Animation frames are preview-only and may contain an incomplete typing prefix.
    if (!api || state.externalEditTransition || state.compileStatus !== 'success' || state.preview.kind !== 'typst' ||
        state.preview.snapshot.sourceRevision !==
          createEditorCompileWorkspace(state).sourceRevision) return

    const workspace = createWorkspaceProviderInput(createEditorCompileWorkspace(state))
    const filePath = workspace.mainFilePath
    const requestKey = createEditorCompileRequestKey(state)
    let cancelled = false
    void api.documentPrefixRange({ workspace, filePath }).then((prefix) => {
      if (cancelled || createEditorCompileRequestKey(stateRef.current) !== requestKey) return
      const active = sessionRef.current
      if (!active) {
        canonicalRangeRef.current = prefix
        setCanonicalRange(prefix)
      }
    }).catch((error) => {
      if (!cancelled && createEditorCompileRequestKey(stateRef.current) === requestKey) {
        console.error('Document preamble range query failed', error)
      }
    })
    return () => { cancelled = true }
  }, [api, available, state.compileStatus, state.externalEditTransition, state.preview.kind,
    state.preview.snapshot.sourceRevision, state.workspace.mainFilePath,
    state.workspace.sourceRevision, state.preamblePreview?.draftRevision, stateRef])

  useEffect(() => {
    const pending = pendingOpenPromptRef.current
    if (!pending) return
    const prefix = canonicalRangeRef.current
    if (
      !available ||
      state.activeEditingSurface !== 'document' ||
      state.workspace.rootPath !== pending.rootPath ||
      state.workspace.sourceRevision !== pending.sourceRevision ||
      !isSameSourceRange(state.selectedSourceRange, pending.originRange) ||
      !prefix ||
      !isSourceRangeWithinDocumentPrefixEditingRange(pending.range, prefix)
    ) {
      updatePendingOpenPrompt(null)
    }
  }, [
    available,
    canonicalRange,
    state.activeEditingSurface,
    state.selectedSourceRange,
    state.workspace.rootPath,
    state.workspace.sourceRevision,
    updatePendingOpenPrompt
  ])

  const openPendingAction = useCallback((
    prefix: SourceRange,
    action: PendingPreambleOpenAction
  ): boolean => {
    if (action.kind === 'temporary-opening') {
      return openSession(prefix, { temporaryOpening: true })
    }
    if (action.kind === 'initial-edit') {
      return openSession(prefix, { initialEdit: action.initialEdit })
    }
    return openSession(prefix, { selection: action.selection })
  }, [openSession])

  const queueOpenPrompt = useCallback((
    range: SourceRange,
    action: PendingPreambleOpenAction,
    acceptsDirectInput: boolean
  ): boolean => {
    const current = stateRef.current
    if (!available || current.activeEditingSurface !== 'document' ||
        !current.selectedSourceRange) return false
    const prefix = canonicalRangeRef.current
    if (automaticEntryEnabled) {
      if (!prefix || !isSourceRangeWithinDocumentPrefixEditingRange(range, prefix)) return false
      return openPendingAction(prefix, action)
    }
    updatePendingOpenPrompt({
      range: cloneSourceRange(range),
      originRange: cloneSourceRange(current.selectedSourceRange),
      action: clonePendingOpenAction(action),
      acceptsDirectInput,
      rootPath: current.workspace.rootPath,
      sourceRevision: current.workspace.sourceRevision
    })
    return true
  }, [automaticEntryEnabled, available, openPendingAction, stateRef, updatePendingOpenPrompt])

  const confirmOpenPrompt = useCallback((): boolean => {
    const pending = pendingOpenPromptRef.current
    const prefix = canonicalRangeRef.current
    const current = stateRef.current
    if (!pending) return false
    if (
      !prefix ||
      !available ||
      current.activeEditingSurface !== 'document' ||
      current.workspace.rootPath !== pending.rootPath ||
      current.workspace.sourceRevision !== pending.sourceRevision ||
      !isSameSourceRange(current.selectedSourceRange, pending.originRange) ||
      !isSourceRangeWithinDocumentPrefixEditingRange(pending.range, prefix)
    ) {
      updatePendingOpenPrompt(null)
      return false
    }

    updatePendingOpenPrompt(null)
    return openPendingAction(prefix, pending.action)
  }, [available, openPendingAction, stateRef, updatePendingOpenPrompt])

  const dismissOpenPrompt = useCallback((): void => {
    if (!pendingOpenPromptRef.current) return
    updatePendingOpenPrompt(null)
    setDocumentFocusRequest((request) => request + 1)
  }, [updatePendingOpenPrompt])

  const insertPendingOpenText = useCallback((text: string): boolean => {
    const pending = pendingOpenPromptRef.current
    if (!text || !pending) return false
    if (!pending.acceptsDirectInput) {
      updatePendingOpenPrompt(null)
      return false
    }
    if (!confirmOpenPrompt()) return false
    return sessionRef.current?.inputModel.insertText(text) ?? false
  }, [confirmOpenPrompt, updatePendingOpenPrompt])

  const preparePendingOpenInput = useCallback((): boolean => {
    const pending = pendingOpenPromptRef.current
    if (!pending) return false
    if (pending.acceptsDirectInput) return true
    updatePendingOpenPrompt(null)
    return false
  }, [updatePendingOpenPrompt])

  const handleOpenPromptKeyDown = useCallback((
    event: ReactKeyboardEvent<HTMLElement>
  ): boolean => {
    const pending = pendingOpenPromptRef.current
    if (!pending) return false
    if (event.key === 'Escape') {
      event.preventDefault()
      dismissOpenPrompt()
      return true
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      confirmOpenPrompt()
      return true
    }
    if (event.key.length !== 1 || event.altKey || event.ctrlKey || event.metaKey) return false
    if (!pending.acceptsDirectInput) {
      updatePendingOpenPrompt(null)
      return false
    }
    event.preventDefault()
    insertPendingOpenText(event.key)
    return true
  }, [confirmOpenPrompt, dismissOpenPrompt, insertPendingOpenText, updatePendingOpenPrompt])

  function changeDraft(source: string, endOffset: number, selection: SourceSelection): void {
    const active = sessionRef.current
    if (!active) return
    const clampedEnd = Math.max(0, Math.min(source.length, endOffset))
    if (source.slice(clampedEnd) !==
        active.originalSource.slice(active.originalRange.end.offset)) return
    const nextRange = createSourceRangeForSelection({
      source,
      mainFilePath: active.filePath,
      selection: { start: 0, end: clampedEnd }
    })
    if (!nextRange) return
    active.inputModel.setSelection(clampSelection(selection, documentPreambleViewportEndOffset(source, clampedEnd)))
    applySession({
      ...active,
      draftSource: source,
      draftRange: nextRange,
      selection: clampSelection(selection, documentPreambleViewportEndOffset(source, clampedEnd)),
      touched: true
    })
    setPendingFinish(false)
  }

  return {
    inputModel: session?.inputModel ?? null,
    hasSession: () => sessionRef.current !== null,
    hasPendingOpenPrompt: () => pendingOpenPromptRef.current !== null,
    preparePendingOpenInput,
    insertText: (text) => sessionRef.current?.inputModel.insertText(text) ?? false,
    insertPendingOpenText,
    handleOpenPromptKeyDown,
    range: session?.draftRange ?? (
      canonicalRange?.filePath === state.workspace.mainFilePath ? canonicalRange : null
    ),
    pendingOpenPrompt: pendingOpenPrompt?.range ?? null,
    draftSource: session?.draftSource ?? null,
    sessionId: session?.id ?? null,
    visible: session !== null,
    focusRequest,
    documentFocusRequest,
    toggle() {
      updatePendingOpenPrompt(null)
      if (sessionRef.current) requestFinish()
      else {
        const prefix = canonicalRangeRef.current
        if (prefix) openSession(prefix, { temporaryOpening: true })
      }
    },
    openForDocumentBoundaryMove(candidate, direction) {
      const prefix = canonicalRangeRef.current
      if (!prefix || !shouldOpenDocumentPrefixForBoundaryMove({
        candidate, direction, prefix
      })) return false
      return queueOpenPrompt(prefix, { kind: 'temporary-opening' }, false)
    },
    openForDocumentMove(candidate, target) {
      const prefix = canonicalRangeRef.current
      if (!prefix || !target || !isSourceRangeInsideDocumentPrefix(candidate, prefix) ||
          !shouldOpenDocumentPrefixForTarget(target, prefix)) return false
      return queueOpenPrompt(target.range, {
        kind: 'selection',
        selection: { start: candidate.start.offset, end: candidate.start.offset }
      }, false)
    },
    openForSourceEdit(request) {
      const prefix = canonicalRangeRef.current
      if (!prefix || !shouldPreambleOwnSourceEdit({
        candidate: request.range,
        prefix,
        hasInitialEdit: Boolean(request.initialEdit)
      })) return false
      if (request.activation === 'automatic-document-feedback') {
        const current = stateRef.current
        if (!available || current.activeEditingSurface !== 'document' ||
            !isSameSourceRange(current.selectedSourceRange, request.range)) return false
        return queueOpenPrompt(request.range, request.initialEdit
          ? {
              kind: 'initial-edit',
              initialEdit: createPreambleInitialEdit(request.range, request.initialEdit)
            }
          : {
              kind: 'selection',
              selection: {
                start: request.range.start.offset,
                end: request.range.end.offset
              }
            }, true)
      }
      updatePendingOpenPrompt(null)
      return openSession(prefix, request.initialEdit
        ? { initialEdit: createPreambleInitialEdit(request.range, request.initialEdit) }
        : {
            selection: {
              start: request.range.start.offset,
              end: request.range.end.offset
            }
          })
    },
    confirmOpenPrompt,
    dismissOpenPrompt,
    activate(selection) {
      const active = sessionRef.current
      if (!active) return
      const viewportEnd = documentPreambleViewportEndOffset(
        active.draftSource, active.draftRange.end.offset
      )
      const nextSelection = clampSelection(selection, viewportEnd)
      active.inputModel.setSelection(nextSelection)
      if (sameSelection(active.selection, nextSelection)) return
      const next = { ...active, selection: nextSelection }
      sessionRef.current = next
      setSession(next)
      const selectedRange = createSourceRangeForSelection({
        source: next.draftSource,
        mainFilePath: next.filePath,
        selection: normalizedSelection(nextSelection)
      })
      updateState((current) => activatePreambleEditingSurface(
        selectedRange ? applyPreambleSelection(current, next.id, selectedRange) : current
      ))
    },
    changeDraft,
    requestFocus() {
      if (sessionRef.current) setFocusRequest((request) => request + 1)
    },
    exitToDocument(direction) { requestFinish(direction) },
    activateDocument() {
      updatePendingOpenPrompt(null)
      if (sessionRef.current) {
        requestFinish()
        return
      }
      updateState(activateDocumentEditingSurface)
    },
    cancel() {
      if (sessionRef.current) cancelSession()
      else dismissOpenPrompt()
    }
  }
}

function isCurrentPreambleDraftSuccessful(
  state: EditorState,
  session: PreambleDraftSession
): boolean {
  if (session.draftSource === session.originalSource && !state.preamblePreview) {
    return state.compileStatus === 'success' && state.preview.kind === 'typst' &&
      state.preview.snapshot.sourceRevision === state.workspace.sourceRevision
  }
  return state.preamblePreview?.sessionId === session.id &&
    state.preamblePreview.draftSource === session.draftSource &&
    state.compileStatus === 'success' && state.preview.kind === 'typst' &&
    state.preview.snapshot.sourceRevision === state.workspace.sourceRevision + 1
}

function clampSelection(selection: SourceSelection, endOffset: number): SourceSelection {
  return {
    start: Math.max(0, Math.min(endOffset, selection.start)),
    end: Math.max(0, Math.min(endOffset, selection.end))
  }
}

function normalizedSelection(selection: SourceSelection): SourceSelection {
  return {
    start: Math.min(selection.start, selection.end),
    end: Math.max(selection.start, selection.end)
  }
}

function sameSelection(left: SourceSelection, right: SourceSelection): boolean {
  return left.start === right.start && left.end === right.end
}

function createPreambleInitialEdit(
  range: SourceRange,
  initialEdit: NonNullable<SourceEditSurfaceRequest['initialEdit']>
): PreambleInitialEdit {
  return {
    range: {
      start: range.start.offset,
      end: range.end.offset
    },
    replacement: initialEdit.replacement,
    selection: { ...initialEdit.selection }
  }
}

function clonePendingOpenAction(action: PendingPreambleOpenAction): PendingPreambleOpenAction {
  if (action.kind === 'temporary-opening') return action
  if (action.kind === 'selection') {
    return { kind: 'selection', selection: { ...action.selection } }
  }
  return {
    kind: 'initial-edit',
    initialEdit: {
      range: { ...action.initialEdit.range },
      replacement: action.initialEdit.replacement,
      selection: { ...action.initialEdit.selection }
    }
  }
}

function createSelectionForInitialEdit(
  prefix: SourceRange,
  initialEdit: PreambleInitialEdit
): { start: number; end: number } | null {
  const range = initialEdit.range
  if (!range || range.start < prefix.start.offset || range.end > prefix.end.offset ||
      range.start > range.end || initialEdit.selection.start < 0 ||
      initialEdit.selection.end < initialEdit.selection.start ||
      initialEdit.selection.end > initialEdit.replacement.length) return null
  return range
}
