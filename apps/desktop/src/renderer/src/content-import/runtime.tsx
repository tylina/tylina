import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type JSX,
  type MutableRefObject
} from 'react'
import type { TylinaApi } from '../../../shared/document-intelligence'
import type { ContentImportApi } from '../../../shared/content-import'
import type { WorkspacePersistenceApi } from '../../../shared/workspace-persistence'
import type { AppLocale } from '../../../shared/locale'
import type { MathConversionMode } from '@tylina/document-intelligence'
import type { EditorState } from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import type { ContentPasteSession } from '../clipboard/content-import-model'
import {
  readActiveMonacoCommandSelection,
  selectActiveMonacoEditorRange,
  type ActiveMonacoCommandSelection
} from '../source-editor/monaco/active-editor-command'
import { ContentImportTool } from './tool-ui'
import type { ContentImportTarget } from './source-model'

export function useContentPasteSession({
  state,
  hasSourceLens
}: {
  state: EditorState
  hasSourceLens: boolean
}): {
  session: ContentPasteSession | null
  sessionRef: MutableRefObject<ContentPasteSession | null>
  updateSession(session: ContentPasteSession | null): void
} {
  const [session, setSession] = useState<ContentPasteSession | null>(null)
  const sessionRef = useRef(session)
  sessionRef.current = session
  const updateSession = useCallback((nextSession: ContentPasteSession | null) => {
    sessionRef.current = nextSession
    setSession(nextSession)
  }, [])

  useEffect(() => {
    if (!session) return
    const range = state.selectedSourceRange
    const file = state.workspace.files[session.filePath]
    const activeSource = session.candidates[session.activeFormat]
    const isCurrent = Boolean(
      !hasSourceLens &&
      state.activeEditingSurface === 'document' &&
      range &&
      file &&
      activeSource !== null &&
      range.filePath === session.filePath &&
      range.start.offset === session.start &&
      range.end.offset === session.end &&
      file.contents.slice(session.start, session.end) === activeSource
    )
    if (!isCurrent) updateSession(null)
  }, [
    hasSourceLens,
    session,
    state.activeEditingSurface,
    state.selectedSourceRange,
    state.workspace.sourceRevision,
    updateSession
  ])

  return { session, sessionRef, updateSession }
}

export function ConnectedContentImportTool({
  api,
  documentIntelligence,
  workspacePersistence,
  locale,
  mathConversionMode,
  onMathConversionModeChange,
  state,
  sourceCommands,
  hasSourceLens
}: {
  api?: ContentImportApi
  documentIntelligence?: TylinaApi['documentIntelligence']
  workspacePersistence?: WorkspacePersistenceApi
  locale: AppLocale
  mathConversionMode: MathConversionMode
  onMathConversionModeChange(mode: MathConversionMode): void
  state: EditorState
  sourceCommands: DocumentSourceCommands
  hasSourceLens: boolean
}): JSX.Element | null {
  const [isOpen, setIsOpen] = useState(false)
  const [target, setTarget] = useState<ContentImportTarget | null>(null)
  const stateRef = useRef(state)
  const hasSourceLensRef = useRef(hasSourceLens)
  stateRef.current = state
  hasSourceLensRef.current = hasSourceLens

  useEffect(() => {
    return api?.onShowTool(() => {
      if (hasSourceLensRef.current) return
      setTarget(captureContentImportTarget({
        state: stateRef.current,
        activeMonaco: readActiveMonacoCommandSelection()
      }))
      setIsOpen(true)
    })
  }, [api])

  if (!isOpen || !documentIntelligence) return null

  return (
    <ContentImportTool
      state={state}
      target={target}
      documentIntelligence={documentIntelligence}
      workspacePersistence={workspacePersistence}
      locale={locale}
      mathConversionMode={mathConversionMode}
      onMathConversionModeChange={onMathConversionModeChange}
      readClipboard={api?.readClipboard}
      onClose={() => {
        setIsOpen(false)
        setTarget(null)
      }}
      onInsert={(source, resources) => {
        if (!target) return false
        const result = sourceCommands.pasteAtCapturedRange({
          text: source,
          filePath: target.filePath,
          start: target.startOffset,
          end: target.endOffset,
          expectedSource: target.expectedSource,
          expectedRevision: target.expectedRevision,
          resources: resources.map(({ resource }) => resource)
        })
        if (result?.status !== 'applied') return false
        if (target.surface !== 'document') {
          const nextSource =
            target.expectedSource.slice(0, target.startOffset) +
            source +
            target.expectedSource.slice(target.endOffset)
          selectActiveMonacoEditorRange({
            surface: target.surface,
            expectedValue: nextSource,
            selection: {
              start: target.startOffset,
              end: target.startOffset + source.length
            },
            focus: true
          })
        }
        return true
      }}
    />
  )
}

export function captureContentImportTarget({
  state,
  activeMonaco
}: {
  state: EditorState
  activeMonaco: ActiveMonacoCommandSelection | null
}): ContentImportTarget | null {
  if (
    (state.activeEditingSurface === 'source' || state.activeEditingSurface === 'prefix') &&
    activeMonaco?.surface === state.activeEditingSurface &&
    activeMonaco.filePath &&
    state.workspace.files[activeMonaco.filePath]
  ) {
    return {
      surface: state.activeEditingSurface,
      filePath: activeMonaco.filePath,
      startOffset: activeMonaco.start,
      endOffset: activeMonaco.end,
      expectedSource: activeMonaco.value,
      expectedRevision: state.workspace.sourceRevision
    }
  }
  if (state.activeEditingSurface !== 'document' || !state.selectedSourceRange) return null
  const range = state.selectedSourceRange
  const source = state.workspace.files[range.filePath]?.contents
  if (source === undefined) return null
  return {
    surface: 'document',
    filePath: range.filePath,
    startOffset: range.start.offset,
    endOffset: range.end.offset,
    expectedSource: source,
    expectedRevision: state.workspace.sourceRevision
  }
}
