import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { BibliographyEntry } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  createSourcePaneState,
  type EditorState,
  type SourceSelection
} from '../editor/state'
import { createSourceInsertionTarget, type SourceInsertionTarget } from '../editor/source-insertion-target'
import { createCollapsedSourceRange } from '../editor/source-text'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import {
  applyTextEditToActiveMonacoEditor,
  focusActiveMonacoEditor
} from '../source-editor/monaco/active-editor-command'
import {
  applyPreambleSourceToWorkspace,
  captureActivePreambleEditSession
} from '../editor-tools/preamble-edit-session'

export type BibliographyInsertionState =
  | { stage: 'idle' | 'planning' | 'inserting' }
  | { stage: 'success'; key: string }
  | {
      stage: 'error'
      issue: {
        code: 'not-ready' | 'finish-lens' | 'no-target' | 'stale' | 'provider'
        detail?: string
      }
    }

interface BibliographyInsertionSession {
  activeSurface: EditorState['activeEditingSurface']
  rootPath: string
  sourceRevision: number
  fileVersion: number
  expectedSource: string
  target: SourceInsertionTarget
}

export function useBibliographyController({
  api,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePreambleFocus
}: {
  api: Pick<TylinaApi['documentIntelligence'], 'prepareSourceEdit'> | undefined
  hasActiveSourceLens: boolean
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePreambleFocus(): void
}) {
  const [insertionState, setInsertionState] = useState<BibliographyInsertionState>({
    stage: 'idle'
  })
  const [documentFocusRequest, setDocumentFocusRequest] = useState(0)
  const sourceSelectionRef = useRef<{
    filePath: string
    selection: SourceSelection
  } | null>(null)
  const requestIdRef = useRef(0)
  const successTimerRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current)
  }, [])

  const restoreFocus = useCallback((surface: EditorState['activeEditingSurface']): void => {
    if (surface === 'document') {
      setDocumentFocusRequest((request) => request + 1)
    } else if (surface === 'preamble') {
      restorePreambleFocus()
    } else {
      window.setTimeout(focusActiveMonacoEditor, 0)
    }
  }, [restorePreambleFocus])

  const insertCitation = useCallback(async (entry: BibliographyEntry): Promise<void> => {
    const requestId = ++requestIdRef.current
    if (successTimerRef.current !== null) {
      window.clearTimeout(successTimerRef.current)
      successTimerRef.current = null
    }
    if (!api) {
      setInsertionState({ stage: 'error', issue: { code: 'not-ready' } })
      return
    }
    const repository = sourceRepository()
    const session = captureInsertionSession({
      state: editorStateRef.current,
      repository,
      sourceSelection: sourceSelectionRef.current,
      hasActiveSourceLens
    })
    if (!session) {
      setInsertionState({
        stage: 'error',
        issue: { code: hasActiveSourceLens ? 'finish-lens' : 'no-target' }
      })
      return
    }
    setInsertionState({ stage: 'planning' })

    try {
      const snapshot = repository.getSnapshot()
      const canonicalWorkspace = projectWorkspaceSourceSnapshot(
        editorStateRef.current,
        snapshot
      ).workspace
      const workspace = session.activeSurface === 'preamble'
        ? applyPreambleSourceToWorkspace({
            workspace: canonicalWorkspace,
            filePath: session.target.filePath,
            source: session.expectedSource
          })
        : canonicalWorkspace
      const plan = await api.prepareSourceEdit({
        workspace,
        filePath: session.target.filePath,
        startOffset: session.target.startOffset,
        endOffset: session.target.endOffset,
        replacement: entry.citationSource
      })
      if (requestIdRef.current !== requestId) return
      assertCurrentTarget({
        session,
        state: editorStateRef.current,
        repository,
        sourceSelection: sourceSelectionRef.current,
        hasActiveSourceLens
      })

      const currentSnapshot = repository.getSnapshot()
      const file = currentSnapshot.files.get(session.target.filePath)
      if (!file) throw new Error('stale')
      const source = session.activeSurface === 'preamble'
        ? session.expectedSource
        : file.text.getText()
      const start = plan.replaceStartOffset ?? session.target.startOffset
      const end = plan.replaceEndOffset ?? session.target.endOffset
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        end < start ||
        end > source.length
      ) {
        throw new Error('Tinymist returned an invalid citation source edit')
      }

      setInsertionState({ stage: 'inserting' })
      if (session.activeSurface === 'preamble') {
        const caretOffset = start + (plan.selectionOffset ?? plan.replacement.length)
        const applied = applyTextEditToActiveMonacoEditor({
          surface: 'preamble',
          expectedValue: session.expectedSource,
          selection: {
            start: session.target.startOffset,
            end: session.target.endOffset
          },
          editRange: { start, end },
          text: plan.replacement,
          source: 'bibliography',
          afterSelection: { start: caretOffset, end: caretOffset }
        })
        if (!applied) throw new Error('stale')
        setInsertionState({ stage: 'success', key: entry.key })
        restoreFocus('preamble')
        successTimerRef.current = window.setTimeout(() => {
          successTimerRef.current = null
          setInsertionState({ stage: 'idle' })
        }, 1800)
        return
      }
      const result = repository.applyWorkspaceTextEdit({
        workspaceId: currentSnapshot.id,
        workspaceRevision: currentSnapshot.revision,
        label: 'Insert citation',
        code: 'tylina.bibliography.insertCitation',
        files: [{
          filePath: session.target.filePath,
          fileVersion: file.version,
          edits: [{ start, end, insert: plan.replacement }]
        }]
      })
      if (result.status !== 'applied') throw new Error('stale')
      const nextSource = result.snapshot.files.get(session.target.filePath)?.text.getText()
      if (nextSource === undefined) throw new Error('stale')
      const caretOffset = start + (plan.selectionOffset ?? plan.replacement.length)
      const selectedSourceRange = createCollapsedSourceRange({
        source: nextSource,
        mainFilePath: session.target.filePath,
        offset: caretOffset
      })
      if (session.activeSurface === 'source') {
        sourceSelectionRef.current = {
          filePath: session.target.filePath,
          selection: { start: caretOffset, end: caretOffset }
        }
      }
      setEditorState((current) => ({
        ...projectWorkspaceSourceSnapshot(current, result.snapshot),
        sourceLensPreview: null,
        documentComposition: null,
        documentAnchor: null,
        compileError: null,
        selectedSourceRange,
        selectionLadderStack: [],
        selectedRenderedPositions: [],
        selectedRenderedSelectionBoxes: []
      }))
      setInsertionState({ stage: 'success', key: entry.key })
      restoreFocus(session.activeSurface)
      successTimerRef.current = window.setTimeout(() => {
        successTimerRef.current = null
        setInsertionState({ stage: 'idle' })
      }, 1800)
    } catch (error) {
      if (requestIdRef.current !== requestId) return
      setInsertionState({
        stage: 'error',
        issue: error instanceof Error && error.message !== 'stale'
          ? { code: 'provider', detail: error.message }
          : { code: 'stale' }
      })
    }
  }, [
    api,
    editorStateRef,
    hasActiveSourceLens,
    restoreFocus,
    setEditorState,
    sourceRepository
  ])

  const recordSourceSelection = useCallback(
    (filePath: string, selection: SourceSelection): void => {
      sourceSelectionRef.current = { filePath, selection }
    },
    []
  )

  return {
    insertionState,
    documentFocusRequest,
    insertCitation,
    recordSourceSelection
  }
}

function captureInsertionSession({
  state,
  repository,
  sourceSelection,
  hasActiveSourceLens
}: {
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  sourceSelection: { filePath: string; selection: SourceSelection } | null
  hasActiveSourceLens: boolean
}): BibliographyInsertionSession | null {
  const snapshot = repository.getSnapshot()
  const projectedState =
    state.workspace.rootPath === snapshot.rootPath &&
    state.workspace.sourceRevision === snapshot.sourceRevision
      ? state
      : projectWorkspaceSourceSnapshot(state, snapshot)
  const pane = createSourcePaneState(projectedState)
  const activePreamble = captureActivePreambleEditSession({
    state: projectedState,
    snapshot
  })
  const target = createSourceInsertionTarget({
    activeSurface: projectedState.activeEditingSurface,
    hasActiveSourceLens,
    sourceFilePath: activePreamble?.filePath ?? pane.filePath,
    sourceSelection: activePreamble?.selection ?? (
      sourceSelection?.filePath === pane.filePath
        ? sourceSelection.selection
        : pane.sourceSelection
    ),
    documentRange: projectedState.selectedSourceRange
  })
  const file = target ? snapshot.files.get(target.filePath) : null
  const expectedSource = target
    ? projectedState.activeEditingSurface === 'preamble'
      ? activePreamble?.source
      : file?.text.getText()
    : undefined
  if (!target || !file || expectedSource === undefined ||
      !target.filePath.endsWith('.typ')) return null
  return {
    activeSurface: projectedState.activeEditingSurface,
    rootPath: snapshot.rootPath,
    sourceRevision: snapshot.sourceRevision,
    fileVersion: file.version,
    expectedSource,
    target
  }
}

function assertCurrentTarget({
  session,
  state,
  repository,
  sourceSelection,
  hasActiveSourceLens
}: {
  session: BibliographyInsertionSession
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  sourceSelection: { filePath: string; selection: SourceSelection } | null
  hasActiveSourceLens: boolean
}): void {
  const current = captureInsertionSession({
    state,
    repository,
    sourceSelection,
    hasActiveSourceLens
  })
  if (
    !current ||
    current.activeSurface !== session.activeSurface ||
    current.rootPath !== session.rootPath ||
    current.sourceRevision !== session.sourceRevision ||
    current.fileVersion !== session.fileVersion ||
    current.expectedSource !== session.expectedSource ||
    current.target.filePath !== session.target.filePath ||
    current.target.startOffset !== session.target.startOffset ||
    current.target.endOffset !== session.target.endOffset
  ) {
    throw new Error('stale')
  }
}
