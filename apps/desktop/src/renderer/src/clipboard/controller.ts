import type { ClipboardEvent as ReactClipboardEvent } from 'react'
import type { ContentInputFormat, MathConversionMode } from '@tylina/document-intelligence'

import type { EditorPasteCommand } from '../../../shared/clipboard'
import type { TylinaApi } from '../../../shared/document-intelligence'
import type {
  WorkspacePastedImageWriteResult,
  WorkspacePersistenceApi
} from '../../../shared/workspace-persistence'
import {
  createSelectedWorkspaceSourceText,
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { isSameSourceRange } from '../editor/source-range'
import type { SourceLensLanguageContext } from '../source-lens/language-context'
import {
  applyTextEditToActiveMonacoEditor,
  readActiveMonacoCommandSelection,
  selectActiveMonacoEditorRange,
  type ActiveMonacoCommandSelection
} from '../source-editor/monaco/active-editor-command'
import {
  createEditorClipboardPayload,
  resolveClipboardTextPaste,
  writeTypstSourceToClipboard
} from './conversion'
import {
  finishHtmlToMarkdown,
  prepareHtmlToMarkdown,
  type PreparedHtmlToMarkdown
} from './html-to-markdown'
import {
  automaticRichClipboardHtmlCandidates,
  hasRichClipboardRepresentation
} from './office-rich-text'
import {
  createContentImportCandidates,
  resolveDetectedContentFormat,
  resolvePreferredContentFormat,
  sourceForContentFormat,
  type ContentPasteSession
} from './content-import-model'
import {
  prepareAndApplyDocumentPaste,
  prepareAndApplyPlainTextDocumentPaste
} from './document-paste-application'
import { prepareDocumentPasteCandidates } from './document-paste-plan'
import { discardWrittenRichPasteImages } from './rich-paste-resources'
import { observeDocumentPaste } from './document-paste-observer'
import {
  captureMarkdownPasteTarget,
  currentDocumentPasteTarget,
  disposeMarkdownPasteTarget,
  isSameDocumentPasteTargetSnapshot,
  isMarkdownPasteTargetCurrent,
  type ClipboardPasteSurface as ClipboardSurface,
  type MarkdownPasteTarget
} from './document-paste-target'

interface EditorClipboardSelection {
  surface: ClipboardSurface
  text: string
  plainText?: string
  monaco?: ActiveMonacoCommandSelection
}

export interface EditorClipboardController {
  handleCopyCapture(event: ReactClipboardEvent<HTMLElement>): boolean
  handleCutCapture(event: ReactClipboardEvent<HTMLElement>): boolean
  handlePasteCapture(event: ReactClipboardEvent<HTMLElement>): boolean
  paste(command: EditorPasteCommand): boolean
  selectPasteFormat(format: ContentInputFormat): boolean
}

export function createEditorClipboardController({
  editorState,
  sourceCommands,
  hasActiveSourceLens,
  documentIntelligence,
  workspacePersistence,
  sourceRepository,
  sourceLensLanguageContext = () => null,
  mathConversionMode = () => 'native-typst',
  pasteSession = () => null,
  onPasteSessionChange = () => undefined,
  insertSourceLensText = () => false,
  queuePendingSourceLensAction = () => false,
  readPendingSourceLensSelection = () => null,
  cutPendingSourceLensSelection = () => false,
  cutDocumentSelection = () => false,
  isInlineRawInputActive = () => false,
  pasteInlineRawText = () => false,
  scheduleDocumentAction = (action) => action()
}: {
  editorState(): EditorState
  sourceCommands: DocumentSourceCommands
  hasActiveSourceLens(): boolean
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  workspacePersistence?: WorkspacePersistenceApi
  sourceRepository?(): MonacoWorkspaceSourceRepository
  sourceLensLanguageContext?(): SourceLensLanguageContext | null
  mathConversionMode?(): MathConversionMode
  pasteSession?(): ContentPasteSession | null
  onPasteSessionChange?(session: ContentPasteSession | null): void
  insertSourceLensText?(text: string): boolean
  queuePendingSourceLensAction?(action: () => unknown): boolean
  readPendingSourceLensSelection?(): string | null
  cutPendingSourceLensSelection?(): boolean
  cutDocumentSelection?(): boolean
  isInlineRawInputActive?(): boolean
  pasteInlineRawText?(text: string): boolean
  scheduleDocumentAction?(
    action: () => unknown,
    onSourceLens?: () => unknown
  ): void
}): EditorClipboardController {
  const copyOrCut = (
    event: ReactClipboardEvent<HTMLElement>,
    cut: boolean
  ): boolean => {
    const surface = clipboardSurfaceForTarget(event.target)
    if (!surface) return false
    const pendingSourceLensText = readPendingSourceLensSelection()
    if (pendingSourceLensText) {
      event.preventDefault()
      event.stopPropagation()
      writeTypstSourceToClipboard(event.clipboardData, pendingSourceLensText)
      if (cut) cutPendingSourceLensSelection()
      return true
    }
    const selection = readClipboardSelection({
      surface,
      state: editorState()
    })
    if (!selection?.text) return false

    event.preventDefault()
    event.stopPropagation()
    writeTypstSourceToClipboard(event.clipboardData, selection.text, selection.plainText)
    if (cut) applyCut(selection, cutDocumentSelection)
    return true
  }

  const pastePlainTextToDocument = (text: string): boolean => {
    if (!text) return false
    if (!documentIntelligence) return true
    const target = captureMarkdownPasteTarget({
      surface: 'document',
      state: editorState(),
      getState: editorState,
      sourceLensLanguageContext: sourceLensLanguageContext(),
      repository: sourceRepository?.()
    })
    if (!target || target.surface !== 'document') return false
    void prepareAndApplyPlainTextDocumentPaste({
      provider: documentIntelligence,
      target,
      text,
      mathConversionMode: mathConversionMode(),
      sourceCommands,
      isCurrent: () => isMarkdownPasteTargetCurrent(target, editorState()),
      currentTarget: target.trackedTarget
        ? () => currentDocumentPasteTarget(target, editorState())
        : undefined
    }).catch((error) => {
      console.error('Plain-text paste planning failed', error)
    }).finally(() => disposeMarkdownPasteTarget(target))
    return true
  }

  const pastePayload = (
    command: EditorPasteCommand,
    surface: ClipboardSurface
  ): boolean => {
    if (surface === 'document' && isInlineRawInputActive()) {
      const text = inlineRawClipboardText(command)
      return text ? pasteInlineRawText(text) : false
    }
    if (command.mode === 'plain-text' && surface === 'document') {
      return pastePlainTextToDocument(command.payload.plainText)
    }
    if (command.mode === 'markdown') {
      if (!command.payload.plainText) return false
      if (!documentIntelligence) return surface === 'document'
      const target = captureMarkdownPasteTarget({
        surface,
        state: editorState(),
        getState: editorState,
        sourceLensLanguageContext: sourceLensLanguageContext(),
        repository: sourceRepository?.()
      })
      if (!target) return false
      void prepareAndApplyMarkdownPaste({
        markdown: command.payload.plainText,
        target,
        editorState,
        sourceCommands,
        documentIntelligence,
        sourceRepository,
        mathConversionMode: mathConversionMode()
      }).finally(() => disposeMarkdownPasteTarget(target))
      return true
    }
    if (command.mode === 'smart' && surface === 'document') {
      const text = command.payload.typstSource ?? command.payload.markdownText ??
        command.payload.texSource ?? command.payload.plainText
      if (!text && !command.payload.html) return false
      if (!documentIntelligence) return true
      const target = captureMarkdownPasteTarget({
        surface,
        state: editorState(),
        getState: editorState,
        sourceLensLanguageContext: sourceLensLanguageContext(),
        repository: sourceRepository?.()
      })
      if (!target || target.surface !== 'document') return false
      void prepareAndApplySmartContentPaste({
        command,
        target,
        editorState,
        sourceCommands,
        documentIntelligence,
        workspacePersistence,
        onPasteSessionChange,
        mathConversionMode: mathConversionMode()
      }).finally(() => disposeMarkdownPasteTarget(target))
      return true
    }
    const html = resolveHtmlPaste(command, surface)
    if (html) {
      if (!documentIntelligence) return surface === 'document'
      const target = captureMarkdownPasteTarget({
        surface,
        state: editorState(),
        getState: editorState,
        sourceLensLanguageContext: sourceLensLanguageContext(),
        repository: sourceRepository?.()
      })
      if (!target) return false
      void prepareAndApplyHtmlPaste({
        prepared: html,
        plainFallback: command.payload.plainText || null,
        target,
        editorState,
        sourceCommands,
        documentIntelligence,
        workspacePersistence,
        sourceRepository,
        mathConversionMode: mathConversionMode()
      }).finally(() => disposeMarkdownPasteTarget(target))
      return true
    }
    if (command.mode === 'rich-text' && surface === 'document') {
      return pastePlainTextToDocument(command.payload.plainText)
    }
    const resolved = surface === 'document' || command.mode !== 'smart'
      ? resolveClipboardTextPaste(command)
      : resolveSourceSurfacePaste(command)
    if (!resolved?.text) return false
    return applyPaste({
      surface,
      text: resolved.text,
      state: editorState(),
      sourceCommands
    })
  }

  const dispatchPastePayload = (
    command: EditorPasteCommand,
    surface: ClipboardSurface
  ): boolean => {
    if (surface !== 'document') return pastePayload(command, surface)
    let completed = false
    let applied = false
    scheduleDocumentAction(
      () => {
        applied = pastePayload(command, surface)
        completed = true
      },
      () => {
        const text = queuedSourceLensPasteText(command)
        return (
          (text ? insertSourceLensText(text) : false) ||
          queuePendingSourceLensAction(() => pasteCommand(command)) ||
          pastePayload(command, 'lens')
        )
      }
    )
    return completed ? applied : true
  }
  const pasteCommand = (command: EditorPasteCommand): boolean =>
    dispatchPastePayload(command, activeClipboardSurface({
      state: editorState(),
      hasActiveSourceLens: hasActiveSourceLens()
    }))

  return {
    handleCopyCapture: (event) => copyOrCut(event, false),
    handleCutCapture: (event) => copyOrCut(event, true),
    handlePasteCapture(event) {
      const surface = clipboardSurfaceForTarget(event.target)
      if (!surface) return false
      const command: EditorPasteCommand = {
        mode: 'smart',
        payload: createEditorClipboardPayload(event.clipboardData)
      }
      if (!dispatchPastePayload(command, surface)) return false
      event.preventDefault()
      event.stopPropagation()
      return true
    },
    paste: pasteCommand,
    selectPasteFormat(format) {
      const session = pasteSession()
      if (!session || session.activeFormat === format) return false
      const source = sourceForContentFormat(session, format)
      if (source === null) return false
      const state = editorState()
      const range = state.selectedSourceRange
      const file = state.workspace.files[session.filePath]
      if (
        !range ||
        !file ||
        range.filePath !== session.filePath ||
        range.start.offset !== session.start ||
        range.end.offset !== session.end ||
        file.contents.slice(session.start, session.end) !==
          session.candidates[session.activeFormat]
      ) {
        onPasteSessionChange(null)
        return false
      }
      const result = sourceCommands.paste(source)
      if (result?.status !== 'applied') return false
      onPasteSessionChange({
        ...session,
        activeFormat: format,
        end: session.start + source.length
      })
      return true
    }
  }
}

function inlineRawClipboardText(command: EditorPasteCommand): string | null {
  return (
    command.payload.plainText ||
    command.payload.typstSource ||
    command.payload.markdownText ||
    command.payload.texSource ||
    null
  )
}

function queuedSourceLensPasteText(command: EditorPasteCommand): string | null {
  if (command.mode === 'plain-text') return command.payload.plainText || null
  if (command.mode !== 'smart') return null
  return resolveSourceSurfacePaste(command)?.text ?? null
}

function resolveHtmlPaste(
  command: EditorPasteCommand,
  surface: ClipboardSurface
): PreparedHtmlToMarkdown | null {
  const shouldConvertHtml = command.mode === 'rich-text' || (
    command.mode === 'smart' &&
    surface === 'document' &&
    command.payload.typstSource === undefined &&
    !command.payload.codeEditor &&
    hasRichClipboardRepresentation(command.payload)
  )
  if (!shouldConvertHtml) return null

  const candidate = prepareRichClipboardCandidate(command, command.mode === 'smart')
  if (!candidate) return null
  return candidate.prepared
}

async function prepareAndApplySmartContentPaste({
  command,
  target,
  editorState,
  sourceCommands,
  documentIntelligence,
  workspacePersistence,
  onPasteSessionChange,
  mathConversionMode
}: {
  command: EditorPasteCommand
  target: Extract<MarkdownPasteTarget, { surface: 'document' }>
  editorState(): EditorState
  sourceCommands: DocumentSourceCommands
  documentIntelligence: TylinaApi['documentIntelligence']
  workspacePersistence?: WorkspacePersistenceApi
  onPasteSessionChange(session: ContentPasteSession | null): void
  mathConversionMode: MathConversionMode
}): Promise<void> {
  let written: WorkspacePastedImageWriteResult[] = []
  observeDocumentPaste({
    stage: 'started',
    sourceRevision: target.expectedRevision
  })
  try {
    const htmlCandidate = prepareHtmlFormatCandidate(command)
    const richCandidate = shouldPreferSmartHtml(command, htmlCandidate)
      ? htmlCandidate
      : null
    const preparedHtml = richCandidate?.prepared ?? null
    const imagePaths: Array<string | null> = preparedHtml?.images.map(() => null) ?? []
    if (preparedHtml && preparedHtml.images.length > 0 && workspacePersistence) {
      const imported = await workspacePersistence.importRichPasteImages({
        rootPath: target.workspace.rootPath,
        sourceFilePath: target.filePath,
        images: preparedHtml.images.map((image, id) => ({ id, url: image.source }))
      })
      for (const image of imported.images) {
        if (image.status !== 'written' || image.id >= imagePaths.length) continue
        imagePaths[image.id] = image.relativePath
        written.push({ resource: image.resource, relativePath: image.relativePath })
      }
    }
    const htmlMarkdown = htmlCandidate
      ? finishHtmlToMarkdown(
          htmlCandidate.prepared,
          richCandidate
            ? imagePaths
            : htmlCandidate.prepared.images.map(() => null)
        ).markdown
      : null
    const text = (command.payload.typstSource ?? command.payload.markdownText ??
      command.payload.texSource ?? command.payload.plainText) || htmlMarkdown
    if (!text) return
    let attempt = currentDocumentPasteTarget(target, editorState())
    while (attempt) {
      const request = {
        workspace: attempt.workspace,
        filePath: attempt.filePath,
        startOffset: attempt.start,
        endOffset: attempt.end
      }
      const [plan, htmlPlan] = await Promise.all([
        documentIntelligence.prepareContentPaste({
          ...request,
          text,
          mathConversionMode
        }),
        htmlMarkdown
          ? Promise.resolve(documentIntelligence.prepareMarkdownPaste({
              ...request,
              markdown: htmlMarkdown,
              mathConversionMode
            }))
              .catch((error) => {
                console.error('HTML candidate conversion failed', error)
                return null
              })
          : Promise.resolve(null)
      ])
      const afterConversion = currentDocumentPasteTarget(target, editorState())
      if (!afterConversion) return
      if (!isSameDocumentPasteTargetSnapshot(afterConversion, attempt)) {
        attempt = afterConversion
        continue
      }
      const rawCandidates = createContentImportCandidates({
        plan,
        htmlSource: htmlPlan?.source || plan.plainSource
      })
      const detectedFormat = resolveDetectedContentFormat({
        plan,
        typstSource: command.payload.typstSource,
        formatHint: command.payload.markdownText !== undefined
          ? 'markdown'
          : command.payload.texSource !== undefined
            ? 'tex'
            : undefined,
        codeEditorLanguage: command.payload.codeEditorLanguage,
        codeEditor: Boolean(command.payload.codeEditor),
        preferHtml: Boolean(richCandidate)
      })
      const prepared = await prepareDocumentPasteCandidates({
        provider: documentIntelligence,
        target: attempt,
        candidates: rawCandidates
      })
      const activeFormat = resolvePreferredContentFormat({
        plan,
        candidates: prepared.candidates,
        typstSource: command.payload.typstSource,
        formatHint: command.payload.markdownText !== undefined
          ? 'markdown'
          : command.payload.texSource !== undefined
            ? 'tex'
            : undefined,
        codeEditorLanguage: command.payload.codeEditorLanguage,
        codeEditor: Boolean(command.payload.codeEditor),
        preferHtml: Boolean(richCandidate && htmlPlan)
      })
      observeDocumentPaste({
        stage: 'planned',
        sourceRevision: attempt.expectedRevision,
        activeFormat
      })
      const beforeApply = currentDocumentPasteTarget(target, editorState())
      if (!beforeApply) {
        observeDocumentPaste({
          stage: 'stale-before-apply',
          sourceRevision: attempt.expectedRevision,
          activeFormat
        })
        return
      }
      if (!isSameDocumentPasteTargetSnapshot(beforeApply, attempt)) {
        attempt = beforeApply
        continue
      }
      const candidates = prepared.candidates
      const source = candidates[activeFormat]
      if (source === null) {
        observeDocumentPaste({
          stage: 'missing-candidate',
          sourceRevision: attempt.expectedRevision,
          activeFormat
        })
        return
      }
      const pasteRequest = {
        text: source,
        filePath: attempt.filePath,
        start: prepared.start,
        end: prepared.end,
        expectedSource: attempt.expectedSource,
        expectedRevision: attempt.expectedRevision,
        resources: written.map(({ resource }) => resource)
      }
      const result = target.trackedTarget
        ? sourceCommands.pasteAtTrackedRange(pasteRequest)
        : sourceCommands.pasteAtCapturedRange(pasteRequest)
      observeDocumentPaste({
        stage: result?.status === 'applied' ? 'applied' : 'rejected',
        sourceRevision: attempt.expectedRevision,
        activeFormat,
        resultStatus: result?.status ?? 'null'
      })
      if (result?.status !== 'applied') {
        const retry = currentDocumentPasteTarget(target, editorState())
        if (
          !retry ||
          isSameDocumentPasteTargetSnapshot(retry, attempt)
        ) return
        attempt = retry
        continue
      }
      written = []
      onPasteSessionChange({
        filePath: attempt.filePath,
        start: prepared.start,
        end: prepared.start + source.length,
        activeFormat,
        detectedFormat,
        candidates,
        origins: {
          ...(command.payload.plainText ? { plain: 'text/plain' } : {}),
          ...(command.payload.markdownText !== undefined
            ? { markdown: 'text/markdown' }
            : {}),
          ...(command.payload.typstSource !== undefined
            ? { typst: 'application/x-tylina-typst-source' }
            : command.payload.codeEditorLanguage === 'typst'
              ? { typst: 'vscode-editor-data · Typst' }
              : {}),
          ...(htmlCandidate ? { html: htmlCandidate.origin } : {}),
          ...(command.payload.texSource !== undefined ? { tex: 'text/x-tex' } : {})
        }
      })
      return
    }
  } catch (error) {
    observeDocumentPaste({
      stage: 'failed',
      sourceRevision: target.expectedRevision
    })
    console.error('Smart content paste failed', error)
  } finally {
    await discardWrittenRichPasteImages({
      workspacePersistence,
      rootPath: target.workspace.rootPath,
      written
    })
  }
}

interface PreparedRichClipboardCandidate {
  prepared: PreparedHtmlToMarkdown
  origin: string
}

function prepareHtmlFormatCandidate(
  command: EditorPasteCommand
): PreparedRichClipboardCandidate | null {
  const representation = automaticRichClipboardHtmlCandidates(command.payload)[0]
  const plainFallback =
    command.payload.typstSource === undefined &&
    command.payload.markdownText === undefined &&
    command.payload.texSource === undefined &&
    !command.payload.codeEditor
      ? command.payload.plainText
      : undefined
  const html = representation?.html ?? plainFallback
  if (!html) return null
  try {
    return {
      prepared: prepareHtmlToMarkdown(html),
      origin: representation?.origin ?? 'text/plain'
    }
  } catch {
    return null
  }
}

function shouldPreferSmartHtml(
  command: EditorPasteCommand,
  candidate: PreparedRichClipboardCandidate | null
): boolean {
  return Boolean(
    candidate &&
    candidate.origin !== 'text/plain' &&
    command.payload.typstSource === undefined &&
    command.payload.markdownText === undefined &&
    command.payload.texSource === undefined &&
    !command.payload.codeEditor &&
    candidate.prepared.fidelity === 'lossless' &&
    candidate.prepared.hasRichSemantics
  )
}

function prepareRichClipboardCandidate(
  command: EditorPasteCommand,
  requireRichSemantics: boolean
): PreparedRichClipboardCandidate | null {
  for (const candidate of automaticRichClipboardHtmlCandidates(command.payload)) {
    const prepared = prepareHtmlToMarkdown(candidate.html)
    if (
      prepared.fidelity === 'lossless' &&
      (!requireRichSemantics || prepared.hasRichSemantics)
    ) {
      return { prepared, origin: candidate.origin }
    }
  }
  return null
}

async function prepareAndApplyHtmlPaste({
  prepared,
  plainFallback,
  target,
  editorState,
  sourceCommands,
  documentIntelligence,
  workspacePersistence,
  sourceRepository,
  mathConversionMode
}: {
  prepared: PreparedHtmlToMarkdown
  plainFallback: string | null
  target: MarkdownPasteTarget
  editorState(): EditorState
  sourceCommands: DocumentSourceCommands
  documentIntelligence: TylinaApi['documentIntelligence']
  workspacePersistence?: WorkspacePersistenceApi
  sourceRepository?(): MonacoWorkspaceSourceRepository
  mathConversionMode: MathConversionMode
}): Promise<void> {
  let written: WorkspacePastedImageWriteResult[] = []
  try {
    const imagePaths: Array<string | null> = prepared.images.map(() => null)
    if (prepared.images.length > 0 && workspacePersistence && target.surface !== 'lens') {
      const imported = await workspacePersistence.importRichPasteImages({
        rootPath: target.workspace.rootPath,
        sourceFilePath: target.filePath,
        images: prepared.images.map((image, id) => ({ id, url: image.source }))
      })
      for (const image of imported.images) {
        if (image.status !== 'written' || image.id >= imagePaths.length) continue
        imagePaths[image.id] = image.relativePath
        written.push({ resource: image.resource, relativePath: image.relativePath })
      }
    }
    if (!isMarkdownPasteTargetCurrent(target, editorState())) {
      await discardWrittenRichPasteImages({
        workspacePersistence,
        rootPath: target.workspace.rootPath,
        written
      })
      return
    }

    const markdown = finishHtmlToMarkdown(prepared, imagePaths).markdown
    const applied = markdown.length > 0 && await prepareAndApplyMarkdownPaste({
      markdown,
      target,
      editorState,
      sourceCommands,
      documentIntelligence,
      sourceRepository,
      mathConversionMode,
      resources: written
    })
    if (applied) {
      written = []
      return
    }
  } catch (error) {
    console.error('Rich-text paste conversion failed', error)
  }
  await discardWrittenRichPasteImages({
    workspacePersistence,
    rootPath: target.workspace.rootPath,
    written
  })
  if (
    plainFallback &&
    isMarkdownPasteTargetCurrent(target, editorState())
  ) {
    if (target.surface === 'document') {
      try {
        await prepareAndApplyPlainTextDocumentPaste({
          provider: documentIntelligence,
          target,
          text: plainFallback,
          mathConversionMode,
          sourceCommands,
          isCurrent: () => isMarkdownPasteTargetCurrent(target, editorState()),
          currentTarget: target.trackedTarget
            ? () => currentDocumentPasteTarget(target, editorState())
            : undefined
        })
      } catch (error) {
        console.error('Rich-text plain fallback planning failed', error)
      }
      return
    }
    applyPlainTextToMarkdownPasteTarget({
      text: plainFallback,
      target,
      sourceCommands
    })
  }
}

async function prepareAndApplyMarkdownPaste({
  markdown,
  target,
  editorState,
  sourceCommands,
  documentIntelligence,
  sourceRepository,
  mathConversionMode,
  resources = []
}: {
  markdown: string
  target: MarkdownPasteTarget
  editorState(): EditorState
  sourceCommands: DocumentSourceCommands
  documentIntelligence: TylinaApi['documentIntelligence']
  sourceRepository?(): MonacoWorkspaceSourceRepository
  mathConversionMode: MathConversionMode
  resources?: readonly WorkspacePastedImageWriteResult[]
}): Promise<boolean> {
  try {
    if (target.surface === 'document') {
      return prepareAndApplyDocumentPaste({
        provider: documentIntelligence,
        target,
        sourceCommands,
        resources: resources.map(({ resource }) => resource),
        isCurrent: () => isMarkdownPasteTargetCurrent(target, editorState()),
        currentTarget: target.trackedTarget
          ? () => currentDocumentPasteTarget(target, editorState())
          : undefined,
        prepareSource: async (current) => {
          const plan = await documentIntelligence.prepareMarkdownPaste({
            workspace: current.workspace,
            filePath: current.filePath,
            startOffset: current.start,
            endOffset: current.end,
            markdown,
            mathConversionMode
          })
          return plan.source
        }
      })
    }
    const plan = await documentIntelligence.prepareMarkdownPaste({
      workspace: target.workspace,
      filePath: target.filePath,
      startOffset: target.start,
      endOffset: target.end,
      markdown,
      mathConversionMode
    })
    if (!isMarkdownPasteTargetCurrent(target, editorState())) return false
    if (resources.length > 0) {
      if (target.surface === 'lens' || !sourceRepository) return false
      const repository = sourceRepository()
      const snapshot = repository.getSnapshot()
      const file = snapshot.files.get(target.filePath)
      if (
        snapshot.revision !== target.expectedRevision ||
        file?.text.getText() !== target.expectedValue
      ) return false
      const result = repository.applyWorkspaceTextEdit({
        workspaceId: snapshot.id,
        workspaceRevision: snapshot.revision,
        label: 'Paste rich text',
        code: 'tylina.clipboard.paste-rich-text',
        files: [{
          filePath: target.filePath,
          fileVersion: file.version,
          edits: [{
            start: target.localStart,
            end: target.localEnd,
            insert: plan.source
          }]
        }],
        resources: resources.map(({ resource }) => resource)
      })
      if (result.status !== 'applied') return false
      const nextValue =
        target.expectedValue.slice(0, target.localStart) +
        plan.source +
        target.expectedValue.slice(target.localEnd)
      selectActiveMonacoEditorRange({
        surface: target.surface,
        expectedValue: nextValue,
        selection: {
          start: target.localStart,
          end: target.localStart + plan.source.length
        },
        focus: true
      })
      return true
    }
    return Boolean(applyTextEditToActiveMonacoEditor({
      surface: target.surface,
      expectedValue: target.expectedValue,
      selection: { start: target.localStart, end: target.localEnd },
      text: plan.source,
      source: 'clipboard-paste-markdown',
      afterSelection: {
        start: target.localStart,
        end: target.localStart + plan.source.length
      },
      focus: true
    }))
  } catch (error) {
    console.error('Markdown paste conversion failed', error)
    return false
  }
}

function applyPlainTextToMarkdownPasteTarget({
  text,
  target,
  sourceCommands
}: {
  text: string
  target: MarkdownPasteTarget
  sourceCommands: DocumentSourceCommands
}): boolean {
  if (target.surface === 'document') {
    return sourceCommands.paste(text)?.status === 'applied'
  }
  return Boolean(applyTextEditToActiveMonacoEditor({
    surface: target.surface,
    expectedValue: target.expectedValue,
    selection: { start: target.localStart, end: target.localEnd },
    text,
    source: 'clipboard-paste-rich-fallback',
    afterSelection: {
      start: target.localStart,
      end: target.localStart + text.length
    },
    focus: true
  }))
}

function resolveSourceSurfacePaste(
  command: EditorPasteCommand
): ReturnType<typeof resolveClipboardTextPaste> {
  const text = command.payload.typstSource ?? command.payload.plainText
  return text ? { text, kind: command.payload.typstSource !== undefined
    ? 'typst-source'
    : 'plain-text' } : null
}

function clipboardSurfaceForTarget(target: EventTarget | null): ClipboardSurface | null {
  if (!(target instanceof Element)) return null
  if (target.closest('.sourceLens')) return 'lens'
  if (target.closest('.documentPrefixArea')) return 'prefix'
  if (target.closest('.sourcePaneShell')) return 'source'
  if (target.closest('.documentSurface')) return 'document'
  return null
}

function activeClipboardSurface({
  state,
  hasActiveSourceLens
}: {
  state: EditorState
  hasActiveSourceLens: boolean
}): ClipboardSurface {
  const monaco = readActiveMonacoCommandSelection()
  if (hasActiveSourceLens && monaco?.surface === 'lens') return 'lens'
  if (state.activeEditingSurface === 'source' || state.activeEditingSurface === 'prefix') {
    return state.activeEditingSurface
  }
  return 'document'
}

function readClipboardSelection({
  surface,
  state
}: {
  surface: ClipboardSurface
  state: EditorState
}): EditorClipboardSelection | null {
  if (surface === 'document') {
    const text = createSelectedWorkspaceSourceText({
      workspace: state.workspace,
      selectedSourceRange: state.selectedSourceRange
    })
    if (!text || !state.selectedSourceRange) return null
    const plainText = state.selectedSourceRange.clipboardText
    return {
      surface,
      text,
      ...(plainText !== undefined ? { plainText } : {})
    }
  }

  const monaco = readActiveMonacoCommandSelection()
  if (!monaco || monaco.surface !== surface || monaco.start === monaco.end) return null
  return {
    surface,
    text: monaco.value.slice(monaco.start, monaco.end),
    monaco
  }
}

function applyCut(
  selection: EditorClipboardSelection,
  cutDocumentSelection: () => boolean
): boolean {
  if (selection.surface === 'document') {
    return cutDocumentSelection()
  }
  if (!selection.monaco) return false
  return Boolean(applyTextEditToActiveMonacoEditor({
    surface: selection.monaco.surface,
    expectedValue: selection.monaco.value,
    selection: { start: selection.monaco.start, end: selection.monaco.end },
    text: '',
    source: 'clipboard-cut',
    focus: true
  }))
}

function applyPaste({
  surface,
  text,
  state,
  sourceCommands
}: {
  surface: ClipboardSurface
  text: string
  state: EditorState
  sourceCommands: DocumentSourceCommands
}): boolean {
  if (surface === 'document') {
    return Boolean(state.selectedSourceRange && sourceCommands.paste(text))
  }

  const monaco = readActiveMonacoCommandSelection()
  if (!monaco || monaco.surface !== surface) return false
  return Boolean(applyTextEditToActiveMonacoEditor({
    surface: monaco.surface,
    expectedValue: monaco.value,
    selection: { start: monaco.start, end: monaco.end },
    text,
    source: 'clipboard-paste',
    afterSelection: { start: monaco.start, end: monaco.start + text.length },
    focus: true
  }))
}
