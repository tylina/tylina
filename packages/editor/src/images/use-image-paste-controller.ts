import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ClipboardEvent as ReactClipboardEvent,
  Dispatch,
  MutableRefObject,
  SetStateAction
} from 'react'

import type { TranslationKey } from '@tylina/editor-host/locale'
import type { InsertImageCommand } from '@tylina/editor-host/editor-commands'
import type { WorkspacePersistenceApi, WorkspacePastedImageWriteResult } from '@tylina/editor-host/workspace-persistence'
import { createSourceRangeForSelection, type EditorState } from '../editor/state'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import { resolveTinymistSyntaxModeAt } from '../source-editor/language-service/code-context'
import {
  focusActiveMonacoEditor,
  readActiveMonacoCommandSelection
} from '../source-editor/monaco/active-editor-command'
import { extractClipboardImage, readClipboardImageBase64 } from './clipboard'
import { createTypstImageInsertion } from './model'

export interface ImagePasteNoticeState {
  kind: 'success' | 'error'
  message: string
}

interface ImagePasteSession {
  activeSurface: Exclude<EditorState['activeEditingSurface'], 'preamble'>
  workspaceId: string
  rootPath: string
  sourceRevision: number
  filePath: string
  fileVersion: number
  startOffset: number
  endOffset: number
}

type ImageInsertInput = Extract<InsertImageCommand, { kind: 'insert' }>

export function useImagePasteController({
  workspacePersistence,
  languageServiceSession,
  hasActiveSourceLens,
  editorStateRef,
  setEditorState,
  sourceRepository,
  restorePreambleFocus,
  t
}: {
  workspacePersistence: WorkspacePersistenceApi | undefined
  languageServiceSession: SourceEditorLanguageServiceSession | null
  hasActiveSourceLens: boolean
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  restorePreambleFocus(): void
  t(key: TranslationKey, values?: Record<string, string | number>): string
}) {
  const [notice, setNotice] = useState<ImagePasteNoticeState | null>(null)
  const [documentFocusRequest, setDocumentFocusRequest] = useState(0)
  const noticeTimerRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
  }, [])

  const showNotice = useCallback((next: ImagePasteNoticeState): void => {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    setNotice(next)
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null
      setNotice(null)
    }, next.kind === 'error' ? 3600 : 2200)
  }, [])

  const beginImageInsertion = useCallback((
    readImage: () => Promise<ImageInsertInput>
  ): void => {
    if (hasActiveSourceLens) {
      showNotice({ kind: 'error', message: t('image.finishLens') })
      return
    }
    if (editorStateRef.current.activeEditingSurface === 'preamble') {
      showNotice({ kind: 'error', message: t('image.finishPreamble') })
      return
    }
    if (!workspacePersistence || !languageServiceSession) {
      showNotice({ kind: 'error', message: t('image.notReady') })
      return
    }

    const repository = sourceRepository()
    const session = captureImagePasteSession({
      state: editorStateRef.current,
      repository
    })
    if (!session) {
      showNotice({ kind: 'error', message: t('image.noTarget') })
      return
    }

    void applyImagePaste({
      readImage,
      session,
      workspacePersistence,
      languageServiceSession,
      editorStateRef,
      setEditorState,
      repository,
      restorePreambleFocus,
      requestDocumentFocus: () => setDocumentFocusRequest((request) => request + 1),
      showNotice,
      t
    })
  }, [
    editorStateRef,
    hasActiveSourceLens,
    languageServiceSession,
    restorePreambleFocus,
    setEditorState,
    showNotice,
    sourceRepository,
    t,
    workspacePersistence
  ])

  const handlePasteCapture = useCallback((event: ReactClipboardEvent<HTMLElement>): boolean => {
    if (!isImagePasteEditorTarget(event.target)) return false
    if (
      event.target instanceof Element &&
      event.target.closest('.documentSurface') &&
      (event.clipboardData.getData?.('text/html') ?? '').trim()
    ) return false
    const image = extractClipboardImage(event.clipboardData)
    if (!image) return false
    event.preventDefault()
    event.stopPropagation()
    beginImageInsertion(async () => ({
      kind: 'insert',
      mimeType: image.mimeType,
      contentsBase64: await readClipboardImageBase64(image.file),
      ...(image.file.name ? { suggestedName: image.file.name } : {})
    }))
    return true
  }, [beginImageInsertion])

  const insertImage = useCallback((command: InsertImageCommand): void => {
    if (command.kind === 'error') {
      showNotice({ kind: 'error', message: t(imageCommandErrorKey(command.reason)) })
      return
    }
    beginImageInsertion(async () => command)
  }, [beginImageInsertion, showNotice, t])

  return { handlePasteCapture, insertImage, notice, documentFocusRequest }
}

function isImagePasteEditorTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(
    '.documentSurface, .sourcePaneShell, .documentPreambleArea, .sourceLens'
  ))
}

async function applyImagePaste({
  readImage,
  session,
  workspacePersistence,
  languageServiceSession,
  editorStateRef,
  setEditorState,
  repository,
  restorePreambleFocus,
  requestDocumentFocus,
  showNotice,
  t
}: {
  readImage: () => Promise<ImageInsertInput>
  session: ImagePasteSession
  workspacePersistence: WorkspacePersistenceApi
  languageServiceSession: SourceEditorLanguageServiceSession
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  repository: MonacoWorkspaceSourceRepository
  restorePreambleFocus(): void
  requestDocumentFocus(): void
  showNotice(notice: ImagePasteNoticeState): void
  t(key: TranslationKey, values?: Record<string, string | number>): string
}): Promise<void> {
  let written: WorkspacePastedImageWriteResult | null = null
  try {
    const snapshot = repository.getSnapshot()
    const workspace = projectWorkspaceSourceSnapshot(editorStateRef.current, snapshot).workspace
    const [image, mode] = await Promise.all([
      readImage(),
      resolveTinymistSyntaxModeAt({
        session: languageServiceSession,
        workspace,
        filePath: session.filePath,
        offset: session.startOffset
      })
    ])
    if (mode === 'comment' || mode === 'raw') throw new Error('unsupported-context')
    assertCurrentImagePasteSession({ session, state: editorStateRef.current, repository })

    written = await workspacePersistence.writePastedWorkspaceImage({
      rootPath: session.rootPath,
      sourceFilePath: session.filePath,
      mimeType: image.mimeType,
      contentsBase64: image.contentsBase64,
      ...(image.suggestedName ? { suggestedName: image.suggestedName } : {})
    })
    const replacement = createTypstImageInsertion({ mode, relativePath: written.relativePath })
    if (replacement === null) throw new Error('unsupported-context')
    assertCurrentImagePasteSession({ session, state: editorStateRef.current, repository })

    const result = repository.applyWorkspaceTextEdit({
      workspaceId: session.workspaceId,
      workspaceRevision: session.sourceRevision,
      label: 'Insert image',
      code: 'tylina.image.insert',
      files: [{
        filePath: session.filePath,
        fileVersion: session.fileVersion,
        edits: [{
          start: session.startOffset,
          end: session.endOffset,
          insert: replacement
        }]
      }],
      resources: [written.resource]
    })
    if (result.status !== 'applied') throw new Error('stale')
    const nextSource = result.snapshot.files.get(session.filePath)?.text.getText()
    if (nextSource === undefined) throw new Error('stale')
    const selectedSourceRange = createSourceRangeForSelection({
      source: nextSource,
      mainFilePath: session.filePath,
      selection: {
        start: session.startOffset,
        end: session.startOffset + replacement.length
      }
    })
    if (!selectedSourceRange) throw new Error('stale')
    setEditorState((state) => ({
      ...projectWorkspaceSourceSnapshot(state, result.snapshot),
      sourceLensPreview: null,
      documentComposition: null,
      documentAnchor: null,
      compileError: null,
      selectedSourceRange,
      selectionLadderStack: [],
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    }))
    const insertedPath = written.relativePath
    written = null
    restoreImagePasteFocus(session.activeSurface, {
      restorePreambleFocus,
      requestDocumentFocus
    })
    showNotice({ kind: 'success', message: t('image.pasted', { path: insertedPath }) })
  } catch (error) {
    if (written) {
      await workspacePersistence.discardPastedWorkspaceImage({
        rootPath: session.rootPath,
        resourcePath: written.resource.path,
        contentsBase64: written.resource.contentsBase64 ?? ''
      }).catch(() => undefined)
    }
    const code = error instanceof Error ? error.message : ''
    showNotice({
      kind: 'error',
      message:
        code === 'unsupported-context'
          ? t('image.unsupportedContext')
          : code === 'clipboard-image-size'
            ? t('image.tooLarge')
            : code === 'stale'
              ? t('image.stale')
              : t('image.failed')
    })
  }
}

function imageCommandErrorKey(
  reason: Extract<InsertImageCommand, { kind: 'error' }>['reason']
): TranslationKey {
  if (reason === 'empty-clipboard') return 'image.emptyClipboard'
  if (reason === 'unsupported-type') return 'image.unsupportedType'
  if (reason === 'too-large') return 'image.tooLarge'
  return 'image.failed'
}

function captureImagePasteSession({
  state,
  repository
}: {
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
}): ImagePasteSession | null {
  const snapshot = repository.getSnapshot()
  const activeSurface = state.activeEditingSurface
  if (activeSurface === 'preamble') return null
  let filePath: string | null = null
  let startOffset = -1
  let endOffset = -1

  if (activeSurface === 'source') {
    const active = readActiveMonacoCommandSelection()
    if (
      !active ||
      active.surface !== activeSurface ||
      !active.filePath
    ) return null
    filePath = active.filePath
    startOffset = active.start
    endOffset = active.end
  } else {
    const range = state.selectedSourceRange
    if (!range) return null
    filePath = range.filePath
    startOffset = range.start.offset
    endOffset = range.end.offset
  }

  const file = snapshot.files.get(filePath)
  if (
    !file ||
    startOffset < 0 ||
    endOffset < startOffset ||
    endOffset > file.text.getText().length
  ) return null
  return {
    activeSurface,
    workspaceId: snapshot.id,
    rootPath: snapshot.rootPath,
    sourceRevision: snapshot.revision,
    filePath,
    fileVersion: file.version,
    startOffset,
    endOffset
  }
}

function assertCurrentImagePasteSession({
  session,
  state,
  repository
}: {
  session: ImagePasteSession
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
}): void {
  const snapshot = repository.getSnapshot()
  if (
    snapshot.id !== session.workspaceId ||
    snapshot.rootPath !== session.rootPath ||
    snapshot.revision !== session.sourceRevision ||
    snapshot.files.get(session.filePath)?.version !== session.fileVersion ||
    state.activeEditingSurface !== session.activeSurface
  ) throw new Error('stale')

  if (session.activeSurface === 'source') {
    const active = readActiveMonacoCommandSelection()
    if (
      active?.surface !== session.activeSurface ||
      active.filePath !== session.filePath ||
      active.start !== session.startOffset ||
      active.end !== session.endOffset
    ) throw new Error('stale')
    return
  }
  const range = state.selectedSourceRange
  if (
    range?.filePath !== session.filePath ||
    range.start.offset !== session.startOffset ||
    range.end.offset !== session.endOffset
  ) throw new Error('stale')
}

function restoreImagePasteFocus(
  surface: ImagePasteSession['activeSurface'],
  actions: { restorePreambleFocus(): void; requestDocumentFocus(): void }
): void {
  if (surface === 'document') actions.requestDocumentFocus()
  else window.setTimeout(focusActiveMonacoEditor, 0)
}
