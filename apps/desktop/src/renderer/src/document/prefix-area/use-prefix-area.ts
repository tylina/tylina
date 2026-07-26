import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { DocumentTarget, SourceRange } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../../shared/document-intelligence'
import type { MonacoWorkspaceSourceRepository } from '../../editor/source-repository/monaco-workspace-source-repository'
import type { SourceEditSurfaceRequest } from '../../editor/source-edit-surface'
import {
  activateDocumentEditingSurface,
  activatePrefixEditingSurface,
  applySelectedSourceRange,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createSourceRangeForSelection,
  createWorkspaceProviderInput,
  type DocumentArrowDirection,
  type EditorState,
  type SourceSelection
} from '../../editor/state'
import {
  documentPrefixViewportEndOffset,
  isSourceRangeInsideDocumentPrefix,
  isSourceRangeWithinDocumentPrefixEditingRange,
  shouldOpenDocumentPrefixForBoundaryMove,
  shouldOpenDocumentPrefixForTarget
} from './model'
import {
  applyInitialDocumentPrefixEdit,
  insertEmptyDocumentPrefixLine,
  removeUnmodifiedTemporaryDocumentPrefixLine,
  type DocumentPrefixTemporaryLineSession
} from './source-command'

export interface DocumentPrefixAreaController {
  range: SourceRange | null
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
  activate(source: string, selection: SourceSelection): void
  updateTrackedEnd(source: string, endOffset: number): void
  requestFocus(): void
  exitToDocument(
    direction: 'right' | 'down',
    sourceOverride?: string,
    prefixEndOffsetOverride?: number
  ): void
  activateDocument(): void
}

export function useDocumentPrefixArea({
  api,
  repository,
  state,
  stateRef,
  setState,
  available
}: {
  api: TylinaApi['documentIntelligence'] | undefined
  repository: MonacoWorkspaceSourceRepository
  state: EditorState
  stateRef: MutableRefObject<EditorState>
  setState: Dispatch<SetStateAction<EditorState>>
  available: boolean
}): DocumentPrefixAreaController {
  const [range, setRange] = useState<SourceRange | null>(null)
  const [visible, setVisible] = useState(false)
  const [focusRequest, setFocusRequest] = useState(0)
  const [documentFocusRequest, setDocumentFocusRequest] = useState(0)
  const activeRange = range?.filePath === state.workspace.mainFilePath ? range : null
  const rangeRef = useRef(range)
  const visibleRef = useRef(visible)
  const temporaryLineSessionRef = useRef<DocumentPrefixTemporaryLineSession | null>(null)
  rangeRef.current = activeRange
  visibleRef.current = visible && activeRange !== null

  const updateVisible = useCallback((next: boolean): void => {
    visibleRef.current = next
    setVisible(next)
  }, [])

  const updateState = useCallback((update: (current: EditorState) => EditorState): void => {
    setState((current) => {
      const next = update(current)
      stateRef.current = next
      return next
    })
  }, [setState, stateRef])

  useEffect(() => {
    temporaryLineSessionRef.current = null
    rangeRef.current = null
    setRange(null)
    updateVisible(false)
    if (stateRef.current.activeEditingSurface === 'prefix') {
      updateState(activateDocumentEditingSurface)
    }
  }, [
    state.workspace.rootPath,
    state.workspace.mainFilePath,
    stateRef,
    updateState,
    updateVisible
  ])

  const open = useCallback((prefix: SourceRange, selection?: SourceSelection): void => {
    const source = stateRef.current.workspace.files[prefix.filePath]?.contents
    if (source === undefined) return
    const viewportEnd = documentPrefixViewportEndOffset(source, prefix.end.offset)
    const targetSelection = selection ?? { start: viewportEnd, end: viewportEnd }
    const start = Math.max(prefix.start.offset, Math.min(viewportEnd, targetSelection.start))
    const end = Math.max(prefix.start.offset, Math.min(viewportEnd, targetSelection.end))
    const selectedRange = createSourceRangeForSelection({
      source,
      mainFilePath: prefix.filePath,
      selection: {
        start: Math.min(start, end),
        end: Math.max(start, end)
      }
    })
    if (!selectedRange) return
    updateVisible(true)
    setFocusRequest((request) => request + 1)
    updateState((current) =>
      activatePrefixEditingSurface(applySelectedSourceRange(current, selectedRange))
    )
  }, [stateRef, updateState, updateVisible])

  const removeTemporaryLine = useCallback(() => {
    const session = temporaryLineSessionRef.current
    temporaryLineSessionRef.current = null
    if (!session) return null
    return removeUnmodifiedTemporaryDocumentPrefixLine({
      state: stateRef.current,
      repository,
      session
    })
  }, [repository, stateRef])

  const exitToDocument = useCallback((
    _direction: 'right' | 'down',
    sourceOverride?: string,
    prefixEndOffsetOverride?: number
  ): void => {
    const prefix = rangeRef.current
    if (!prefix) return
    const removed = removeTemporaryLine()
    const nextPrefix = removed?.range ?? prefix
    if (removed) {
      rangeRef.current = removed.range
      setRange(removed.range)
    }
    const source = removed?.source ?? sourceOverride ??
      stateRef.current.workspace.files[prefix.filePath]?.contents
    if (source === undefined) return
    const prefixEndOffset = removed
      ? removed.range.end.offset
      : prefixEndOffsetOverride ?? prefix.end.offset
    const boundary = createSourceRangeForSelection({
      source,
      mainFilePath: nextPrefix.filePath,
      selection: { start: prefixEndOffset, end: prefixEndOffset }
    })
    updateVisible(false)
    setDocumentFocusRequest((request) => request + 1)
    updateState((current) => {
      const base = removed?.state ?? current
      return activateDocumentEditingSurface(
        boundary ? applySelectedSourceRange(base, boundary) : base
      )
    })
  }, [removeTemporaryLine, stateRef, updateState, updateVisible])

  const openExplicitly = useCallback((): boolean => {
    if (!available) return false
    if (visibleRef.current) return true

    const prefix = rangeRef.current
    if (!prefix) return false
    const source = stateRef.current.workspace.files[prefix.filePath]?.contents
    if (source === undefined) return false
    if (prefix.start.offset === prefix.end.offset && source.length > 0) {
      const inserted = insertEmptyDocumentPrefixLine({
        state: stateRef.current,
        repository,
        prefix
      })
      if (!inserted) return false
      temporaryLineSessionRef.current = inserted.temporaryLineSession
      rangeRef.current = inserted.range
      setRange(inserted.range)
      updateVisible(true)
      setFocusRequest((request) => request + 1)
      updateState(() => inserted.state)
      return true
    }

    open(prefix)
    return true
  }, [available, open, repository, stateRef, updateState, updateVisible])

  const toggle = useCallback((): void => {
    if (visibleRef.current) {
      exitToDocument('right')
      return
    }
    openExplicitly()
  }, [exitToDocument, openExplicitly])

  useEffect(() => {
    if (!available) {
      temporaryLineSessionRef.current = null
      rangeRef.current = null
      setRange(null)
      updateVisible(false)
      if (stateRef.current.activeEditingSurface === 'prefix') {
        updateState(activateDocumentEditingSurface)
      }
      return
    }
    if (
      !api ||
      state.compileStatus !== 'success' ||
      state.preview.kind !== 'typst' ||
      state.preview.snapshot.sourceRevision !==
        createEditorCompileWorkspace(state).sourceRevision
    ) {
      return
    }

    const workspace = createWorkspaceProviderInput(state.workspace)
    const filePath = workspace.mainFilePath
    const requestKey = createEditorCompileRequestKey(state)
    let cancelled = false
    void api.documentPrefixRange({ workspace, filePath }).then((prefix) => {
      const current = stateRef.current
      if (
        cancelled ||
        createEditorCompileRequestKey(current) !== requestKey ||
        current.workspace.mainFilePath !== filePath
      ) {
        return
      }
      rangeRef.current = prefix
      setRange(prefix)
      const selectedRange = current.selectedSourceRange
      if (
        visibleRef.current &&
        current.activeEditingSurface === 'prefix' &&
        selectedRange &&
        !isSourceRangeWithinDocumentPrefixEditingRange(selectedRange, prefix)
      ) {
        temporaryLineSessionRef.current = null
        updateVisible(false)
        setDocumentFocusRequest((request) => request + 1)
        updateState((latest) => {
          const source = latest.workspace.files[prefix.filePath]?.contents
          if (source === undefined) return activateDocumentEditingSurface(latest)
          const boundary = createSourceRangeForSelection({
            source,
            mainFilePath: prefix.filePath,
            selection: { start: prefix.end.offset, end: prefix.end.offset }
          })
          return activateDocumentEditingSurface(
            boundary ? applySelectedSourceRange(latest, boundary) : latest
          )
        })
      }
    }).catch((error) => {
      if (!cancelled) console.error('Document prefix range query failed', error)
    })
    return () => {
      cancelled = true
    }
  }, [
    api,
    available,
    state.compileStatus,
    state.preview.kind,
    state.preview.snapshot.sourceRevision,
    state.workspace.mainFilePath,
    state.workspace.sourceRevision,
    stateRef,
    updateState,
    updateVisible
  ])

  return {
    range: activeRange,
    visible: visible && activeRange !== null,
    focusRequest,
    documentFocusRequest,
    toggle,
    openForDocumentBoundaryMove(candidate, direction) {
      const prefix = rangeRef.current
      if (
        !prefix ||
        !shouldOpenDocumentPrefixForBoundaryMove({
          candidate,
          direction,
          prefix
        })
      ) {
        return false
      }
      return openExplicitly()
    },
    openForDocumentMove(candidate, target) {
      const prefix = rangeRef.current
      if (
        !prefix ||
        !isSourceRangeInsideDocumentPrefix(candidate, prefix) ||
        !shouldOpenDocumentPrefixForTarget(target, prefix)
      ) {
        return false
      }
      open(prefix, { start: candidate.start.offset, end: candidate.start.offset })
      return true
    },
    openForSourceEdit(request) {
      const prefix = rangeRef.current
      if (!prefix || !isSourceRangeWithinDocumentPrefixEditingRange(request.range, prefix)) {
        return false
      }
      if (request.initialEdit) {
        const edited = applyInitialDocumentPrefixEdit({
          state: stateRef.current,
          repository,
          prefix,
          request
        })
        if (!edited) return false
        rangeRef.current = edited.range
        setRange(edited.range)
        updateVisible(true)
        setFocusRequest((focus) => focus + 1)
        updateState(() => edited.state)
        return true
      }
      open(prefix, {
        start: request.range.start.offset,
        end: request.range.end.offset
      })
      return true
    },
    activate(source, selection) {
      const prefix = rangeRef.current
      if (!prefix) return
      const viewportEnd = documentPrefixViewportEndOffset(source, prefix.end.offset)
      const start = Math.max(prefix.start.offset, Math.min(viewportEnd, selection.start))
      const end = Math.max(prefix.start.offset, Math.min(viewportEnd, selection.end))
      const selectedRange = createSourceRangeForSelection({
        source,
        mainFilePath: prefix.filePath,
        selection: { start: Math.min(start, end), end: Math.max(start, end) }
      })
      if (!selectedRange) return
      updateState((current) =>
        activatePrefixEditingSurface(applySelectedSourceRange(current, selectedRange))
      )
    },
    updateTrackedEnd(source, endOffset) {
      const prefix = rangeRef.current
      if (!prefix) return
      const nextRange = createSourceRangeForSelection({
        source,
        mainFilePath: prefix.filePath,
        selection: { start: 0, end: endOffset }
      })
      if (nextRange) {
        rangeRef.current = nextRange
        setRange(nextRange)
      }
    },
    requestFocus() {
      if (visibleRef.current) setFocusRequest((request) => request + 1)
    },
    exitToDocument,
    activateDocument() {
      const removed = removeTemporaryLine()
      if (removed) {
        rangeRef.current = removed.range
        setRange(removed.range)
      }
      updateVisible(false)
      updateState((current) =>
        activateDocumentEditingSurface(removed?.state ?? current)
      )
    }
  }
}
