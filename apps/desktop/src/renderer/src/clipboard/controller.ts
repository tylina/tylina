import type { ClipboardEvent as ReactClipboardEvent } from 'react'
import type { WorkspaceState } from '@tylina/document-intelligence'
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
import { readDocumentSelectionClipboardProjection } from '../editor/selection-clipboard-projection'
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

type ClipboardSurface = 'document' | 'source' | 'prefix' | 'lens'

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
  mathConversionMode = () => 'native-typst',
  pasteSession = () => null,
  onPasteSessionChange = () => undefined
}: {
  editorState(): EditorState
  sourceCommands: DocumentSourceCommands
  hasActiveSourceLens(): boolean
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  workspacePersistence?: WorkspacePersistenceApi
  sourceRepository?(): MonacoWorkspaceSourceRepository
  mathConversionMode?(): MathConversionMode
  pasteSession?(): ContentPasteSession | null
  onPasteSessionChange?(session: ContentPasteSession | null): void
}): EditorClipboardController {
  const copyOrCut = (
    event: ReactClipboardEvent<HTMLElement>,
    cut: boolean
  ): boolean => {
    const surface = clipboardSurfaceForTarget(event.target)
    if (!surface) return false
    const selection = readClipboardSelection({
      surface,
      state: editorState()
    })
    if (!selection?.text) return false

    event.preventDefault()
    event.stopPropagation()
    writeTypstSourceToClipboard(event.clipboardData, selection.text, selection.plainText)
    if (cut) applyCut(selection, sourceCommands)
    return true
  }

  const pastePayload = (
    command: EditorPasteCommand,
    surface: ClipboardSurface
  ): boolean => {
    if (command.mode === 'markdown') {
      if (!command.payload.plainText || !documentIntelligence) return false
      const target = captureMarkdownPasteTarget(surface, editorState())
      if (!target) return false
      void prepareAndApplyMarkdownPaste({
        markdown: command.payload.plainText,
        target,
        editorState,
        sourceCommands,
        documentIntelligence,
        sourceRepository,
        mathConversionMode: mathConversionMode()
      })
      return true
    }
    if (command.mode === 'smart' && surface === 'document') {
      const text = command.payload.typstSource ?? command.payload.markdownText ??
        command.payload.texSource ?? command.payload.plainText
      if (!text && !command.payload.html) return false
      if (!documentIntelligence) {
        return applyPlainFallback(command, surface, editorState(), sourceCommands)
      }
      const target = captureMarkdownPasteTarget(surface, editorState())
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
      })
      return true
    }
    const html = resolveHtmlPaste(command, surface)
    if (html) {
      if (!documentIntelligence) return command.mode === 'smart'
        ? applyPlainFallback(command, surface, editorState(), sourceCommands)
        : false
      const target = captureMarkdownPasteTarget(surface, editorState())
      if (!target) return false
      void prepareAndApplyHtmlPaste({
        prepared: html,
        plainFallback: command.mode === 'smart' ? command.payload.plainText : null,
        target,
        editorState,
        sourceCommands,
        documentIntelligence,
        workspacePersistence,
        sourceRepository,
        mathConversionMode: mathConversionMode()
      })
      return true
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
      if (!pastePayload(command, surface)) return false
      event.preventDefault()
      event.stopPropagation()
      return true
    },
    paste(command) {
      const surface = activeClipboardSurface({
        state: editorState(),
        hasActiveSourceLens: hasActiveSourceLens()
      })
      return pastePayload(command, surface)
    },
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

function applyPlainFallback(
  command: EditorPasteCommand,
  surface: ClipboardSurface,
  state: EditorState,
  sourceCommands: DocumentSourceCommands
): boolean {
  const resolved = resolveClipboardTextPaste(command)
  return Boolean(resolved?.text && applyPaste({
    surface,
    text: resolved.text,
    state,
    sourceCommands
  }))
}

type MarkdownPasteTarget =
  | {
      surface: 'document'
      workspace: WorkspaceState
      filePath: string
      start: number
      end: number
      expectedSource: string
      expectedRevision: number
      expectedRange: NonNullable<EditorState['selectedSourceRange']>
    }
  | {
      surface: 'source' | 'prefix' | 'lens'
      workspace: WorkspaceState
      filePath: string
      start: number
      end: number
      localStart: number
      localEnd: number
      expectedValue: string
      expectedRevision: number
    }

function captureMarkdownPasteTarget(
  surface: ClipboardSurface,
  state: EditorState
): MarkdownPasteTarget | null {
  if (surface === 'document') {
    const range = state.selectedSourceRange
    const file = range ? state.workspace.files[range.filePath] : null
    if (!range || !file) return null
    return {
      surface,
      workspace: createWorkspaceProviderInput(state.workspace),
      filePath: range.filePath,
      start: range.start.offset,
      end: range.end.offset,
      expectedSource: file.contents,
      expectedRevision: state.workspace.sourceRevision,
      expectedRange: range
    }
  }

  const monaco = readActiveMonacoCommandSelection()
  if (!monaco || monaco.surface !== surface) return null
  if (surface === 'lens') return captureLensMarkdownPasteTarget(state, monaco)
  if (!monaco.filePath || !state.workspace.files[monaco.filePath]) return null
  return {
    surface,
    workspace: workspaceWithSource(state.workspace, monaco.filePath, monaco.value),
    filePath: monaco.filePath,
    start: monaco.start,
    end: monaco.end,
    localStart: monaco.start,
    localEnd: monaco.end,
    expectedValue: monaco.value,
    expectedRevision: state.workspace.sourceRevision
  }
}

function captureLensMarkdownPasteTarget(
  state: EditorState,
  monaco: ActiveMonacoCommandSelection
): MarkdownPasteTarget | null {
  const range = state.sourceLensPreview?.sourceRange ?? state.selectedSourceRange
  if (!range) return null
  const canonical = state.workspace.files[range.filePath]?.contents
  if (canonical === undefined) return null
  const rangeStart = range.start.offset
  const baseSource = state.sourceLensPreview?.originalSource ?? canonical
  const fullSource = baseSource.slice(0, rangeStart) + monaco.value + baseSource.slice(range.end.offset)
  return {
    surface: 'lens',
    workspace: workspaceWithSource(state.workspace, range.filePath, fullSource),
    filePath: range.filePath,
    start: rangeStart + monaco.start,
    end: rangeStart + monaco.end,
    localStart: monaco.start,
    localEnd: monaco.end,
    expectedValue: monaco.value,
    expectedRevision: state.workspace.sourceRevision
  }
}

function workspaceWithSource(
  workspace: WorkspaceState,
  filePath: string,
  source: string
): WorkspaceState {
  const providerWorkspace = createWorkspaceProviderInput(workspace)
  return {
    ...providerWorkspace,
    files: {
      ...providerWorkspace.files,
      [filePath]: { path: filePath, contents: source }
    }
  }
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
    if (!isMarkdownPasteTargetCurrent(target, editorState())) {
      return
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
    const request = {
      workspace: target.workspace,
      filePath: target.filePath,
      startOffset: target.start,
      endOffset: target.end
    }
    const [plan, htmlPlan] = await Promise.all([
      documentIntelligence.prepareContentPaste({ ...request, text, mathConversionMode }),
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
    if (!isMarkdownPasteTargetCurrent(target, editorState())) return

    const candidates = createContentImportCandidates({
      plan,
      htmlSource: htmlPlan?.source || plan.plainSource
    })
    const activeFormat = resolvePreferredContentFormat({
      plan,
      candidates,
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
    const source = candidates[activeFormat]
    if (source === null) return
    const result = written.length > 0
      ? sourceCommands.pasteWithResources(
          source,
          written.map(({ resource }) => resource)
        )
      : sourceCommands.paste(source)
    if (result?.status !== 'applied') return
    written = []
    onPasteSessionChange({
      filePath: target.filePath,
      start: target.start,
      end: target.start + source.length,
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
  } catch (error) {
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
    const plan = await documentIntelligence.prepareMarkdownPaste({
      workspace: target.workspace,
      filePath: target.filePath,
      startOffset: target.start,
      endOffset: target.end,
      markdown,
      mathConversionMode
    })
    if (!isMarkdownPasteTargetCurrent(target, editorState())) return false
    if (target.surface === 'document') {
      const result = resources.length > 0
        ? sourceCommands.pasteWithResources(
            plan.source,
            resources.map(({ resource }) => resource)
          )
        : sourceCommands.paste(plan.source)
      return result?.status === 'applied'
    }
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

function isMarkdownPasteTargetCurrent(
  target: MarkdownPasteTarget,
  state: EditorState
): boolean {
  if (target.surface === 'document') {
    return state.workspace.sourceRevision === target.expectedRevision &&
      state.workspace.files[target.filePath]?.contents === target.expectedSource &&
      isSameSourceRange(state.selectedSourceRange, target.expectedRange)
  }
  const monaco = readActiveMonacoCommandSelection()
  return Boolean(
    monaco &&
    monaco.surface === target.surface &&
    monaco.value === target.expectedValue &&
    monaco.start === target.localStart &&
    monaco.end === target.localEnd &&
    (target.surface === 'lens' || state.workspace.sourceRevision === target.expectedRevision)
  )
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

async function discardWrittenRichPasteImages({
  workspacePersistence,
  rootPath,
  written
}: {
  workspacePersistence: WorkspacePersistenceApi | undefined
  rootPath: string
  written: readonly WorkspacePastedImageWriteResult[]
}): Promise<void> {
  if (!workspacePersistence || written.length === 0) return
  await Promise.all(written.map(({ resource }) =>
    Promise.resolve(workspacePersistence.discardPastedWorkspaceImage({
      rootPath,
      resourcePath: resource.path,
      contentsBase64: resource.contentsBase64 ?? ''
    })).catch(() => undefined)
  ))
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
    const plainText = readDocumentSelectionClipboardProjection(
      state.selectedSourceRange,
      text
    )
    return {
      surface,
      text,
      ...(plainText !== null ? { plainText } : {})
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
  sourceCommands: DocumentSourceCommands
): boolean {
  if (selection.surface === 'document') {
    return Boolean(sourceCommands.cut())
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
