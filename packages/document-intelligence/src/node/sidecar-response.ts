import { posix, win32 } from 'node:path'

import type {
  BibliographyEntry,
  ContentPastePlan,
  DocumentContext,
  DocumentFunctionArgumentKind,
  DocumentNode,
  DocumentReuseItem,
  DocumentLinkTarget,
  LinkEditorInspection,
  DocumentTarget,
  IncrementalSvgFrame,
  MarkdownPastePlan,
  MermaidEditorInspection,
  PagePoint,
  PageSize,
  SourceCommandPlan,
  SourceRange,
  SlideDeckInspection,
  TableEditorInspection,
  TheoremInsertionInspection,
  WorkspaceDiagnostic,
  WorkspaceDiagnosticPosition,
  WorkspaceDiagnosticRange,
  WorkspaceState,
  WorkspaceValidation
} from '../index'
import { DOCUMENT_NODE_KINDS, TABLE_EDITOR_ISSUE_CODES, TABLE_PRESETS } from '../index'
import type {
  RenderedPageSummary,
  RenderedPngOverview,
  RenderedPngPage,
  RenderedSvgPage
} from './sidecar-rendering'
import {
  utf8OffsetToUtf16Offset
} from './source-offset'
import { convertSourceRangeFromUtf8Offsets } from './source-range-response'

export { convertSelectionLadderRangesResponse } from './selection-ladder-response'

export interface RenderedPositionResponseItem extends PagePoint {
  pageIndex: number
  height: number
  kind: 'text' | 'element'
}

export interface RenderedSelectionBoxResponseItem {
  pageIndex: number
  x: number
  y: number
  width: number
  height: number
}

export function expectWorkspaceValidation(
  workspace: WorkspaceState,
  response: unknown
): WorkspaceValidation {
  if (
    !isRecord(response) ||
    !isRecord(response.workspaceValidation) ||
    typeof response.workspaceValidation.valid !== 'boolean' ||
    (response.workspaceValidation.error !== undefined &&
      typeof response.workspaceValidation.error !== 'string')
  ) {
    throw new Error('Tinymist sidecar response did not include workspace validation')
  }
  const validation = response.workspaceValidation
  const diagnostics = validation.diagnostics === undefined
    ? []
    : expectWorkspaceDiagnostics(workspace, validation.diagnostics)
  const diagnosticCount = validation.diagnosticCount
  if (
    diagnosticCount !== undefined &&
    (typeof diagnosticCount !== 'number' ||
      !Number.isInteger(diagnosticCount) ||
      diagnosticCount < diagnostics.length)
  ) {
    throw new Error('Tinymist sidecar returned an invalid diagnostic count')
  }
  const diagnosticsTruncated = validation.diagnosticsTruncated
  if (
    diagnosticsTruncated !== undefined &&
    typeof diagnosticsTruncated !== 'boolean'
  ) {
    throw new Error('Tinymist sidecar returned invalid diagnostic truncation metadata')
  }
  const error = typeof validation.error === 'string'
    ? validation.error
    : undefined

  return {
    valid: validation.valid as boolean,
    ...(error ? { error } : {}),
    ...(diagnostics.length > 0 ? { diagnostics } : {}),
    ...(diagnosticCount !== undefined
      ? { diagnosticCount }
      : {}),
    ...(diagnosticsTruncated !== undefined
      ? { diagnosticsTruncated }
      : {})
  }
}

function expectWorkspaceDiagnostics(
  workspace: WorkspaceState,
  value: unknown
): WorkspaceDiagnostic[] {
  if (!Array.isArray(value)) {
    throw new Error('Tinymist sidecar returned invalid workspace diagnostics')
  }
  return value.map((diagnostic) => {
    if (
      !isRecord(diagnostic) ||
      (diagnostic.severity !== 'error' && diagnostic.severity !== 'warning') ||
      typeof diagnostic.message !== 'string' ||
      (diagnostic.hints !== undefined &&
        (!Array.isArray(diagnostic.hints) ||
          diagnostic.hints.some((hint) => typeof hint !== 'string'))) ||
      (diagnostic.range !== undefined && !isRecord(diagnostic.range))
    ) {
      throw new Error('Tinymist sidecar returned an invalid workspace diagnostic')
    }
    return {
      severity: diagnostic.severity,
      message: diagnostic.message,
      ...(diagnostic.hints?.length ? { hints: [...diagnostic.hints] as string[] } : {}),
      ...(diagnostic.range
        ? { range: expectWorkspaceDiagnosticRange(workspace, diagnostic.range) }
        : {})
    }
  })
}

function expectWorkspaceDiagnosticRange(
  workspace: WorkspaceState,
  value: Record<string, unknown>
): WorkspaceDiagnosticRange {
  const filePath = value.filePath
  if (
    typeof filePath !== 'string' ||
    !isWorkspaceDiagnosticPath(workspace, filePath) ||
    !isRecord(value.start) ||
    !isRecord(value.end)
  ) {
    throw new Error('Tinymist sidecar returned an invalid diagnostic source range')
  }
  const start = expectWorkspaceDiagnosticPosition(value.start)
  const end = expectWorkspaceDiagnosticPosition(value.end)
  if (end.offset < start.offset) {
    throw new Error('Tinymist sidecar returned an inverted diagnostic source range')
  }
  return { filePath, start, end }
}

function isWorkspaceDiagnosticPath(
  workspace: WorkspaceState,
  filePath: string
): boolean {
  if (
    Object.hasOwn(workspace.files, filePath) ||
    workspace.filePaths?.includes(filePath)
  ) {
    return true
  }
  if (workspace.rootAccess !== 'filesystem') {
    return false
  }

  const pathApi = pathImplementationFor(workspace.rootPath)
  if (!pathApi || !pathApi.isAbsolute(filePath)) {
    return false
  }
  const relativePath = pathApi.relative(
    pathApi.resolve(workspace.rootPath),
    pathApi.resolve(filePath)
  )
  return (
    relativePath !== '' &&
    relativePath !== '..' &&
    !relativePath.startsWith(`..${pathApi.sep}`) &&
    !pathApi.isAbsolute(relativePath)
  )
}

function pathImplementationFor(path: string): typeof posix | null {
  if (win32.isAbsolute(path) && !posix.isAbsolute(path)) {
    return win32
  }
  if (posix.isAbsolute(path)) {
    return posix
  }
  return null
}

function expectWorkspaceDiagnosticPosition(
  value: Record<string, unknown>
): WorkspaceDiagnosticPosition {
  const { offset, line, column } = value
  if (
    typeof offset !== 'number' ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    typeof line !== 'number' ||
    !Number.isInteger(line) ||
    line < 0 ||
    typeof column !== 'number' ||
    !Number.isInteger(column) ||
    column < 0
  ) {
    throw new Error('Tinymist sidecar returned an invalid diagnostic source position')
  }
  return { offset, line, column }
}

export function expectTheoremInsertionInspection(
  response: unknown
): TheoremInsertionInspection {
  if (
    !isRecord(response) ||
    !isRecord(response.theoremInsertionInspection) ||
    typeof response.theoremInsertionInspection.bindingAvailable !== 'boolean'
  ) {
    throw new Error('Tinymist sidecar response did not include a theorem inspection')
  }
  return {
    bindingAvailable: response.theoremInsertionInspection.bindingAvailable
  }
}

export function convertSourceCommandPlanResponse(
  source: string,
  response: unknown
): SourceCommandPlan | null {
  if (!isRecord(response) || !('sourceCommandPlan' in response)) {
    throw new Error('Tinymist sidecar response did not include a source command plan')
  }
  const plan = response.sourceCommandPlan
  if (plan === null) return null
  if (
    !isRecord(plan) ||
    !Array.isArray(plan.edits) ||
    typeof plan.selectionStartOffset !== 'number' ||
    typeof plan.selectionEndOffset !== 'number'
  ) {
    throw new Error('Tinymist sidecar returned an invalid source command plan')
  }
  const rawEdits = plan.edits.map((edit) => {
    if (
      !isRecord(edit) ||
      typeof edit.startOffset !== 'number' ||
      typeof edit.endOffset !== 'number' ||
      typeof edit.replacement !== 'string'
    ) {
      throw new Error('Tinymist sidecar returned an invalid source command edit')
    }
    return {
      startOffset: edit.startOffset,
      endOffset: edit.endOffset,
      replacement: edit.replacement
    }
  })
  let resultingSource = source
  for (const edit of [...rawEdits].sort((left, right) => right.startOffset - left.startOffset)) {
    const start = utf8OffsetToUtf16Offset(source, edit.startOffset)
    const end = utf8OffsetToUtf16Offset(source, edit.endOffset)
    resultingSource = resultingSource.slice(0, start) + edit.replacement + resultingSource.slice(end)
  }
  return {
    edits: rawEdits.map((edit) => ({
      startOffset: utf8OffsetToUtf16Offset(source, edit.startOffset),
      endOffset: utf8OffsetToUtf16Offset(source, edit.endOffset),
      replacement: edit.replacement
    })),
    selectionStartOffset: utf8OffsetToUtf16Offset(resultingSource, plan.selectionStartOffset),
    selectionEndOffset: utf8OffsetToUtf16Offset(resultingSource, plan.selectionEndOffset)
  }
}

export function expectMarkdownPastePlan(response: unknown): MarkdownPastePlan {
  if (!isRecord(response) || !isRecord(response.markdownPastePlan)) {
    throw new Error('Tinymist sidecar response did not include a markdown paste plan')
  }
  const plan = response.markdownPastePlan
  validateMathImport(plan)
  if (typeof plan.source !== 'string') {
    throw new Error('Tinymist sidecar returned an invalid markdown paste plan')
  }
  return plan as unknown as MarkdownPastePlan
}

export function expectContentPastePlan(response: unknown): ContentPastePlan {
  if (!isRecord(response) || !isRecord(response.contentPastePlan)) {
    throw new Error('Tinymist sidecar response did not include a content paste plan')
  }
  const plan = response.contentPastePlan
  validateMathImport(plan)
  if (
    !['plain', 'markdown', 'typst', 'html', 'tex'].includes(String(plan.detectedFormat)) ||
    typeof plan.plainSource !== 'string' ||
    typeof plan.markdownSource !== 'string' ||
    typeof plan.typstSource !== 'string' ||
    (plan.texSource !== undefined && plan.texSource !== null &&
      typeof plan.texSource !== 'string')
  ) {
    throw new Error('Tinymist sidecar returned an invalid content paste plan')
  }
  return plan as unknown as ContentPastePlan
}

export function expectRenderedPositions(response: unknown): RenderedPositionResponseItem[] {
  if (!isRecord(response) || !Array.isArray(response.positions)) {
    throw new Error('Tinymist sidecar response did not include rendered positions')
  }
  return response.positions as RenderedPositionResponseItem[]
}

export function expectTableEditorInspection(
  workspace: WorkspaceState,
  response: unknown
): TableEditorInspection {
  if (!isRecord(response) || !isRecord(response.tableEditorInspection)) {
    throw new Error('Tinymist sidecar response did not include a table editor inspection')
  }
  const inspection = response.tableEditorInspection
  const model = inspection.model
  if (
    !isRecord(model) ||
    !Number.isInteger(model.columns) ||
    !Number.isInteger(model.headerRows) ||
    typeof model.figure !== 'boolean' ||
    typeof model.caption !== 'string' ||
    !TABLE_PRESETS.includes(model.preset as (typeof TABLE_PRESETS)[number]) ||
    !Array.isArray(model.rows) ||
    !model.rows.every((row) => Array.isArray(row) &&
      row.length === model.columns &&
      row.every((cell) => typeof cell === 'string')) ||
    !hasValidTableColumnTrackOrigins(model) ||
    !hasValidTableEditorSpans(model) ||
    typeof inspection.existing !== 'boolean' ||
    typeof inspection.editable !== 'boolean' ||
    typeof inspection.structureEditable !== 'boolean' ||
    typeof inspection.captionEditable !== 'boolean' ||
    (inspection.clipboardText !== undefined &&
      typeof inspection.clipboardText !== 'string') ||
    (inspection.issue !== undefined &&
      !TABLE_EDITOR_ISSUE_CODES.includes(inspection.issue as (typeof TABLE_EDITOR_ISSUE_CODES)[number]))
  ) {
    throw new Error('Tinymist sidecar returned an invalid table editor inspection')
  }
  const range = inspection.range
    ? convertSourceRangeFromUtf8Offsets(workspace, inspection.range as SourceRange)
    : undefined
  return {
    model: model as unknown as TableEditorInspection['model'],
    existing: inspection.existing,
    editable: inspection.editable,
    structureEditable: inspection.structureEditable,
    captionEditable: inspection.captionEditable,
    ...(typeof inspection.clipboardText === 'string'
      ? { clipboardText: inspection.clipboardText }
      : {}),
    ...(inspection.issue !== undefined
      ? { issue: inspection.issue as TableEditorInspection['issue'] }
      : {}),
    ...(range ? { range } : {})
  }
}

export function expectMermaidEditorInspection(
  workspace: WorkspaceState,
  response: unknown
): MermaidEditorInspection {
  if (!isRecord(response) || !isRecord(response.mermaidEditorInspection)) {
    throw new Error('Tinymist sidecar response did not include a Mermaid editor inspection')
  }
  const inspection = response.mermaidEditorInspection
  if (
    !isRecord(inspection.model) ||
    typeof inspection.model.source !== 'string' ||
    typeof inspection.existing !== 'boolean'
  ) {
    throw new Error('Tinymist sidecar returned an invalid Mermaid editor inspection')
  }
  const range = inspection.range
    ? convertSourceRangeFromUtf8Offsets(workspace, inspection.range as SourceRange)
    : undefined
  return {
    model: { source: inspection.model.source },
    existing: inspection.existing,
    ...(range ? { range } : {})
  }
}

const SLIDE_DECK_KINDS = ['touying', 'polylux', 'generic'] as const
const SLIDE_INSERTION_KINDS = ['section', 'heading', 'slide'] as const

export function expectSlideDeckInspection(
  workspace: WorkspaceState,
  response: unknown
): SlideDeckInspection {
  if (!isRecord(response) || !isRecord(response.slideDeckInspection)) {
    throw new Error('Tinymist sidecar response did not include a slide deck inspection')
  }
  const inspection = response.slideDeckInspection
  if (
    !SLIDE_DECK_KINDS.includes(inspection.kind as (typeof SLIDE_DECK_KINDS)[number]) ||
    typeof inspection.supportsSpeakerNotes !== 'boolean' ||
    !Array.isArray(inspection.insertions) ||
    !inspection.insertions.every((kind) =>
      SLIDE_INSERTION_KINDS.includes(kind as (typeof SLIDE_INSERTION_KINDS)[number])) ||
    !Array.isArray(inspection.pages) ||
    !inspection.pages.every(isSlidePageInspection) ||
    !Array.isArray(inspection.logicalSlides) ||
    !inspection.logicalSlides.every(isSlideLogicalInspection)
  ) {
    throw new Error('Tinymist sidecar returned an invalid slide deck inspection')
  }
  return {
    kind: inspection.kind as SlideDeckInspection['kind'],
    supportsSpeakerNotes: inspection.supportsSpeakerNotes,
    insertions: inspection.insertions as SlideDeckInspection['insertions'],
    pages: inspection.pages.map((page) => {
      const item = page as Record<string, unknown>
      return {
        pageIndex: item.pageIndex as number,
        logicalSlideIndex: item.logicalSlideIndex as number,
        overlayIndex: item.overlayIndex as number,
        ...(typeof item.title === 'string' ? { title: item.title } : {}),
        ...(typeof item.speakerNote === 'string'
          ? { speakerNote: item.speakerNote }
          : {}),
        ...(typeof item.speakerNoteSource === 'string'
          ? { speakerNoteSource: item.speakerNoteSource }
          : {}),
        ...(item.speakerNoteRange
          ? {
              speakerNoteRange: convertSourceRangeFromUtf8Offsets(
                workspace,
                item.speakerNoteRange as SourceRange
              )
            }
          : {})
      }
    }),
    logicalSlides: inspection.logicalSlides.map((slide) => {
      const item = slide as Record<string, unknown>
      return {
        logicalSlideIndex: item.logicalSlideIndex as number,
        firstPageIndex: item.firstPageIndex as number,
        lastPageIndex: item.lastPageIndex as number,
        ...(typeof item.title === 'string' ? { title: item.title } : {}),
        ...(item.range
          ? {
              range: convertSourceRangeFromUtf8Offsets(
                workspace,
                item.range as SourceRange
              )
            }
          : {})
      }
    })
  }
}

function isSlidePageInspection(value: unknown): boolean {
  return isRecord(value) &&
    isNonNegativeInteger(value.pageIndex) &&
    isNonNegativeInteger(value.logicalSlideIndex) &&
    isNonNegativeInteger(value.overlayIndex) &&
    (value.title === undefined || typeof value.title === 'string') &&
    (value.speakerNote === undefined || typeof value.speakerNote === 'string')
}

function isSlideLogicalInspection(value: unknown): boolean {
  return isRecord(value) &&
    isNonNegativeInteger(value.logicalSlideIndex) &&
    isNonNegativeInteger(value.firstPageIndex) &&
    isNonNegativeInteger(value.lastPageIndex) &&
    value.firstPageIndex <= value.lastPageIndex &&
    (value.title === undefined || typeof value.title === 'string') &&
    (value.range === undefined || isRecord(value.range))
}

function isNonNegativeInteger(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0
}

export function expectBibliographyEntries(response: unknown): BibliographyEntry[] {
  if (!isRecord(response) || !Array.isArray(response.bibliographyEntries)) {
    throw new Error('Tinymist sidecar response did not include bibliography entries')
  }
  for (const entry of response.bibliographyEntries) {
    if (
      !isRecord(entry) ||
      typeof entry.key !== 'string' ||
      typeof entry.citationSource !== 'string' ||
      (entry.title !== undefined && typeof entry.title !== 'string')
    ) {
      throw new Error('Tinymist sidecar returned an invalid bibliography entry')
    }
  }
  return response.bibliographyEntries as BibliographyEntry[]
}

export function expectDocumentNodes(
  workspace: WorkspaceState,
  response: unknown
): DocumentNode[] {
  if (!isRecord(response) || !Array.isArray(response.documentNodes)) {
    throw new Error('Tinymist sidecar response did not include document nodes')
  }
  return response.documentNodes.map((node) => convertDocumentNode(workspace, node))
}

export function expectDocumentReuseItems(
  workspace: WorkspaceState,
  response: unknown
): DocumentReuseItem[] {
  if (!isRecord(response) || !Array.isArray(response.documentReuseItems)) {
    throw new Error('Tinymist sidecar response did not include document reuse items')
  }
  return response.documentReuseItems.map((value) => {
    if (
      !isRecord(value) ||
      typeof value.id !== 'string' ||
      value.sourceRevision !== workspace.sourceRevision ||
      typeof value.callee !== 'string' ||
      typeof value.summary !== 'string' ||
      !isRecord(value.range) ||
      !Number.isInteger(value.occurrenceCount) ||
      (value.occurrenceCount as number) < 1
    ) {
      throw new Error('Tinymist sidecar returned an invalid document reuse item')
    }
    return {
      id: value.id,
      sourceRevision: value.sourceRevision as number,
      callee: value.callee,
      summary: value.summary,
      range: convertSourceRangeFromUtf8Offsets(
        workspace,
        value.range as unknown as SourceRange
      ),
      occurrenceCount: value.occurrenceCount as number
    }
  })
}

function convertDocumentNode(workspace: WorkspaceState, value: unknown): DocumentNode {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    value.sourceRevision !== workspace.sourceRevision ||
    (value.parentId !== undefined && typeof value.parentId !== 'string') ||
    typeof value.moveScope !== 'string' ||
    !DOCUMENT_NODE_KINDS.includes(value.kind as DocumentNode['kind']) ||
    typeof value.preview !== 'string' ||
    (value.heading !== undefined && (
      !isRecord(value.heading) ||
      !Number.isInteger(value.heading.level) ||
      (value.heading.level as number) < 1 ||
      typeof value.heading.title !== 'string'
    )) ||
    typeof value.movable !== 'boolean' ||
    typeof value.duplicable !== 'boolean' ||
    typeof value.insertableBelow !== 'boolean' ||
    !isRecord(value.range) ||
    !Array.isArray(value.children)
  ) {
    throw new Error('Tinymist sidecar returned an invalid document node')
  }
  return {
    id: value.id,
    sourceRevision: value.sourceRevision as number,
    ...(value.parentId === undefined ? {} : { parentId: value.parentId }),
    moveScope: value.moveScope,
    kind: value.kind as DocumentNode['kind'],
    preview: value.preview,
    ...(value.heading === undefined
      ? {}
      : {
          heading: {
            level: value.heading.level as number,
            title: value.heading.title as string
          }
        }),
    range: convertSourceRangeFromUtf8Offsets(
      workspace,
      value.range as unknown as SourceRange
    ),
    movable: value.movable,
    duplicable: value.duplicable,
    insertableBelow: value.insertableBelow,
    children: value.children.map((child) => convertDocumentNode(workspace, child))
  }
}

export function expectRenderedSelectionBoxes(
  response: unknown
): RenderedSelectionBoxResponseItem[] {
  if (!isRecord(response) || !Array.isArray(response.boxes)) {
    throw new Error('Tinymist sidecar response did not include rendered selection boxes')
  }
  return response.boxes as RenderedSelectionBoxResponseItem[]
}

export function expectRenderedSelectionBoxGroups(
  response: unknown
): RenderedSelectionBoxResponseItem[][] {
  if (!isRecord(response) || !Array.isArray(response.boxGroups)) {
    throw new Error('Tinymist sidecar response did not include rendered selection box groups')
  }
  return response.boxGroups as RenderedSelectionBoxResponseItem[][]
}

export function convertSourceRangeResponse(
  workspace: WorkspaceState,
  response: unknown
): SourceRange | null {
  if (!isRecord(response) || !('range' in response)) {
    throw new Error('Tinymist sidecar response did not include a source range')
  }
  return response.range
    ? convertSourceRangeFromUtf8Offsets(workspace, response.range as SourceRange)
    : null
}

export function requireSourceRange(workspace: WorkspaceState, response: unknown): SourceRange {
  const range = convertSourceRangeResponse(workspace, response)
  if (!range) throw new Error('Tinymist sidecar did not return a document prefix range')
  return range
}

export function convertDocumentTargetResponse(
  workspace: WorkspaceState,
  response: unknown
): DocumentTarget | null {
  if (!isRecord(response) || !('target' in response)) {
    throw new Error('Tinymist sidecar response did not include a document target')
  }
  const target = response.target as DocumentTarget | null
  if (!target) return null
  return {
    kind: target.kind,
    range: convertSourceRangeFromUtf8Offsets(workspace, target.range),
    ...(target.textEditRange
      ? {
          textEditRange: convertSourceRangeFromUtf8Offsets(
            workspace,
            target.textEditRange
          )
        }
      : {}),
    ...(target.inlineMarkups?.length
      ? {
          inlineMarkups: target.inlineMarkups.map((markup) => ({
            kind: markup.kind,
            range: convertSourceRangeFromUtf8Offsets(workspace, markup.range),
            openingMarkerRange: convertSourceRangeFromUtf8Offsets(
              workspace,
              markup.openingMarkerRange
            ),
            contentRange: convertSourceRangeFromUtf8Offsets(workspace, markup.contentRange),
            closingMarkerRange: convertSourceRangeFromUtf8Offsets(
              workspace,
              markup.closingMarkerRange
            ),
            ...(markup.exitTextInputPlanning
              ? { exitTextInputPlanning: true }
              : {})
          }))
        }
      : {}),
    ...(target.openEnded ? { openEnded: true } : {}),
    ...(target.placeholderAnchor ? { placeholderAnchor: true } : {}),
    ...(target.textInputPlanning ? { textInputPlanning: true } : {})
  }
}

export function expectDocumentLinkTarget(response: unknown): DocumentLinkTarget | null {
  if (!isRecord(response) || !('documentLinkTarget' in response)) {
    throw new Error('Tinymist sidecar response did not include a document link target')
  }
  const target = response.documentLinkTarget
  if (target === null) return null
  if (!isRecord(target) || (target.kind !== 'url' && target.kind !== 'position')) {
    throw new Error('Tinymist sidecar returned an invalid document link target')
  }
  if (target.kind === 'url') {
    if (typeof target.url !== 'string') {
      throw new Error('Tinymist sidecar returned an invalid document link URL')
    }
    return { kind: 'url', url: target.url }
  }
  if (
    typeof target.pageIndex !== 'number' ||
    typeof target.x !== 'number' ||
    typeof target.y !== 'number'
  ) {
    throw new Error('Tinymist sidecar returned an invalid document link position')
  }
  return {
    kind: 'position',
    pageIndex: target.pageIndex,
    x: target.x,
    y: target.y
  }
}

export function expectLinkEditorInspection(
  workspace: WorkspaceState,
  response: unknown
): LinkEditorInspection | null {
  if (!isRecord(response) || !('linkEditorInspection' in response)) {
    throw new Error('Tinymist sidecar response did not include a link editor inspection')
  }
  const inspection = response.linkEditorInspection
  if (inspection === null) return null
  if (
    !isRecord(inspection) ||
    !isRecord(inspection.model) ||
    (inspection.model.destinationKind !== 'url' &&
      inspection.model.destinationKind !== 'label') ||
    typeof inspection.model.destination !== 'string' ||
    typeof inspection.model.title !== 'string' ||
    !isRecord(inspection.range)
  ) {
    throw new Error('Tinymist sidecar returned an invalid link editor inspection')
  }
  return {
    model: {
      destinationKind: inspection.model.destinationKind,
      destination: inspection.model.destination,
      title: inspection.model.title
    },
    range: convertSourceRangeFromUtf8Offsets(
      workspace,
      inspection.range as unknown as SourceRange
    )
  }
}

export function convertDocumentContextResponse(
  workspace: WorkspaceState,
  response: unknown
): DocumentContext | null {
  if (!isRecord(response) || !('documentContext' in response)) {
    throw new Error('Tinymist sidecar response did not include a document context')
  }
  const context = response.documentContext
  if (context === null) return null
  if (
    !isRecord(context) ||
    !DOCUMENT_CONTEXT_KINDS.has(context.kind as DocumentContext['kind']) ||
    !isRecord(context.range) ||
    (context.headingLevel !== undefined && typeof context.headingLevel !== 'number') ||
    !Array.isArray(context.styles) ||
    !context.styles.every((style) =>
      DOCUMENT_CONTEXT_STYLES.has(style as DocumentContext['styles'][number])
    )
  ) {
    throw new Error('Tinymist sidecar returned an invalid document context')
  }
  const semanticSelection = convertDocumentSemanticSelection(
    workspace,
    context.semanticSelection
  )
  const structuralActions = convertDocumentContextStructuralActions(
    workspace,
    context.structuralActions
  )
  return {
    kind: context.kind as DocumentContext['kind'],
    range: convertSourceRangeFromUtf8Offsets(
      workspace,
      context.range as unknown as SourceRange
    ),
    ...(typeof context.headingLevel === 'number'
      ? { headingLevel: context.headingLevel }
      : {}),
    styles: context.styles as DocumentContext['styles'],
    ...(semanticSelection ? { semanticSelection } : {}),
    ...(structuralActions ? { structuralActions } : {})
  }
}

function convertDocumentContextStructuralActions(
  workspace: WorkspaceState,
  value: unknown
): DocumentContext['structuralActions'] {
  if (value === undefined) return undefined
  if (
    !isRecord(value) ||
    !isRecord(value.range) ||
    typeof value.duplicateBelow !== 'boolean' ||
    typeof value.insertBelow !== 'boolean' ||
    typeof value.delete !== 'boolean'
  ) {
    throw new Error('Tinymist sidecar returned invalid Document structural actions')
  }
  return {
    range: convertSourceRangeFromUtf8Offsets(
      workspace,
      value.range as unknown as SourceRange
    ),
    duplicateBelow: value.duplicateBelow,
    insertBelow: value.insertBelow,
    delete: value.delete
  }
}

function convertDocumentSemanticSelection(
  workspace: WorkspaceState,
  value: unknown
): DocumentContext['semanticSelection'] {
  if (value === undefined) return undefined
  if (
    !isRecord(value) ||
    value.kind !== 'functionCall' ||
    typeof value.callee !== 'string' ||
    !Array.isArray(value.arguments)
  ) {
    throw new Error('Tinymist sidecar returned an invalid semantic selection')
  }
  const arguments_ = value.arguments.map((argument) => {
    if (
      !isRecord(argument) ||
      !DOCUMENT_FUNCTION_ARGUMENT_KINDS.has(
        argument.kind as DocumentFunctionArgumentKind
      ) ||
      (argument.name !== undefined && typeof argument.name !== 'string') ||
      typeof argument.preview !== 'string' ||
      typeof argument.truncated !== 'boolean' ||
      typeof argument.valuePreview !== 'string' ||
      typeof argument.valueTruncated !== 'boolean' ||
      !isRecord(argument.range) ||
      !isRecord(argument.valueRange)
    ) {
      throw new Error('Tinymist sidecar returned an invalid function argument')
    }
    return {
      kind: argument.kind as DocumentFunctionArgumentKind,
      ...(typeof argument.name === 'string' ? { name: argument.name } : {}),
      preview: argument.preview,
      truncated: argument.truncated,
      valuePreview: argument.valuePreview,
      valueTruncated: argument.valueTruncated,
      range: convertSourceRangeFromUtf8Offsets(
        workspace,
        argument.range as unknown as SourceRange
      ),
      valueRange: convertSourceRangeFromUtf8Offsets(
        workspace,
        argument.valueRange as unknown as SourceRange
      )
    }
  })
  return {
    kind: 'functionCall',
    callee: value.callee,
    arguments: arguments_
  }
}

const DOCUMENT_CONTEXT_KINDS = new Set<DocumentContext['kind']>([
  'paragraph',
  'heading',
  'bulletList',
  'numberedList',
  'termList',
  'raw',
  'math',
  'mixed'
])

const DOCUMENT_CONTEXT_STYLES = new Set<DocumentContext['styles'][number]>([
  'strong',
  'emphasis',
  'raw'
])

const DOCUMENT_FUNCTION_ARGUMENT_KINDS = new Set<DocumentFunctionArgumentKind>([
  'positional',
  'named',
  'spread',
  'content'
])

export function expectRenderedSvgPages(response: unknown): RenderedSvgPage[] {
  if (!isRecord(response) || !Array.isArray(response.pages)) {
    throw new Error('Tinymist sidecar response did not include rendered SVG pages')
  }
  return response.pages as RenderedSvgPage[]
}

export function expectRenderedPageSummary(response: unknown): RenderedPageSummary {
  if (!isRecord(response) || !isRecord(response.pageSummary)) {
    throw new Error('Tinymist sidecar response did not include a rendered page summary')
  }
  const { pages } = response.pageSummary
  if (!Array.isArray(pages)) {
    throw new Error('Tinymist sidecar returned an invalid rendered page summary')
  }
  const summaryPages = pages.map((page, pageIndex) => {
    if (
      !isRecord(page) ||
      page.pageIndex !== pageIndex ||
      !isRecord(page.pageSize) ||
      typeof page.pageSize.width !== 'number' ||
      !Number.isFinite(page.pageSize.width) ||
      page.pageSize.width <= 0 ||
      typeof page.pageSize.height !== 'number' ||
      !Number.isFinite(page.pageSize.height) ||
      page.pageSize.height <= 0
    ) {
      throw new Error('Tinymist sidecar returned an invalid page summary item')
    }
    return {
      pageIndex,
      pageSize: {
        width: page.pageSize.width,
        height: page.pageSize.height
      }
    }
  })
  return { pages: summaryPages }
}

export function expectRenderedPngPage(response: unknown): RenderedPngPage {
  if (!isRecord(response) || !isRecord(response.pngPage)) {
    throw new Error('Tinymist sidecar response did not include a rendered PNG page')
  }
  return expectRenderedPngPageValue(response.pngPage)
}

export function expectRenderedPngOverview(
  response: unknown,
  expected: { startPageIndex: number; pageCount: number; ppi: number }
): RenderedPngOverview {
  if (!isRecord(response) || !isRecord(response.pngOverview)) {
    throw new Error('Tinymist sidecar response did not include a rendered PNG overview')
  }
  const overview = response.pngOverview
  const totalPageCount = overview.totalPageCount
  if (
    typeof totalPageCount !== 'number' ||
    !Number.isInteger(totalPageCount) ||
    totalPageCount < 1 ||
    !Array.isArray(overview.pages) ||
    overview.pages.length < 1 ||
    overview.pages.length > 8
  ) {
    throw new Error('Tinymist sidecar returned an invalid rendered PNG overview')
  }
  const pages = overview.pages.map(expectRenderedPngPageValue)
  if (pages.some((page, index) =>
    page.pageIndex >= totalPageCount ||
    (index > 0 && page.pageIndex !== pages[index - 1].pageIndex + 1)
  ) ||
    pages[0].pageIndex !== expected.startPageIndex ||
    pages.length > expected.pageCount ||
    pages.some((page) => page.ppi !== expected.ppi)
  ) {
    throw new Error('Tinymist sidecar returned invalid PNG overview page indexes')
  }
  return {
    totalPageCount,
    pages
  }
}

function expectRenderedPngPageValue(page: unknown): RenderedPngPage {
  if (!isRecord(page)) {
    throw new Error('Tinymist sidecar returned an invalid rendered PNG page')
  }
  const { pageIndex, pageSize, pixelWidth, pixelHeight, ppi, pngBase64 } = page
  if (
    typeof pageIndex !== 'number' ||
    !Number.isInteger(pageIndex) ||
    pageIndex < 0 ||
    !isRecord(pageSize) ||
    typeof pageSize.width !== 'number' ||
    !Number.isFinite(pageSize.width) ||
    pageSize.width <= 0 ||
    typeof pageSize.height !== 'number' ||
    !Number.isFinite(pageSize.height) ||
    pageSize.height <= 0 ||
    typeof pixelWidth !== 'number' ||
    !Number.isInteger(pixelWidth) ||
    pixelWidth < 1 ||
    typeof pixelHeight !== 'number' ||
    !Number.isInteger(pixelHeight) ||
    pixelHeight < 1 ||
    typeof ppi !== 'number' ||
    !Number.isFinite(ppi) ||
    ppi <= 0 ||
    typeof pngBase64 !== 'string' ||
    pngBase64.length < 1
  ) {
    throw new Error('Tinymist sidecar returned an invalid rendered PNG page')
  }
  return {
    pageIndex,
    pageSize: { width: pageSize.width, height: pageSize.height },
    pixelWidth,
    pixelHeight,
    ppi,
    pngBase64
  }
}

export function expectIncrementalSvgFrame(
  workspace: WorkspaceState,
  response: unknown
): IncrementalSvgFrame {
  if (!isRecord(response) || !isRecord(response.incrementalSvgFrame)) {
    throw new Error('Tinymist sidecar response did not include an incremental SVG frame')
  }
  const frame = response.incrementalSvgFrame
  if (
    typeof frame.sourceRevision !== 'number' ||
    (frame.frameKind !== 'new' && frame.frameKind !== 'diff-v1') ||
    typeof frame.byteLength !== 'number' ||
    typeof frame.frameBase64 !== 'string' ||
    ('probedDocumentTarget' in frame &&
      frame.probedDocumentTarget !== null &&
      !isRecord(frame.probedDocumentTarget))
  ) {
    throw new Error('Tinymist sidecar response included an invalid incremental SVG frame')
  }
  return {
    sourceRevision: frame.sourceRevision,
    frameKind: frame.frameKind,
    byteLength: frame.byteLength,
    frameBase64: frame.frameBase64,
    ...('probedDocumentTarget' in frame
      ? {
          probedDocumentTarget: convertDocumentTargetResponse(workspace, {
            target: frame.probedDocumentTarget
          })
        }
      : {})
  }
}

function validateMathImport(plan: Record<string, unknown>): void {
  if (
    !isRecord(plan.importedMath) ||
    typeof plan.importedMath.inline !== 'boolean' ||
    typeof plan.importedMath.display !== 'boolean'
  ) {
    throw new Error('Tinymist sidecar returned invalid math import metadata')
  }
}

function hasValidTableEditorSpans(model: Record<string, unknown>): boolean {
  if (model.spans === undefined) return true
  if (!Array.isArray(model.spans) ||
    typeof model.columns !== 'number' ||
    !Array.isArray(model.rows) ||
    typeof model.headerRows !== 'number') return false
  const occupied = new Set<string>()
  for (const value of model.spans) {
    if (!isRecord(value) ||
      !Number.isInteger(value.row) ||
      !Number.isInteger(value.column) ||
      !Number.isInteger(value.rowspan) ||
      !Number.isInteger(value.colspan)) return false
    const { row, column, rowspan, colspan } = value as Record<
      'row' | 'column' | 'rowspan' | 'colspan', number
    >
    if (row < 0 || column < 0 || rowspan < 1 || colspan < 1 ||
      (rowspan === 1 && colspan === 1) ||
      row + rowspan > model.rows.length ||
      column + colspan > model.columns ||
      (row < model.headerRows && row + rowspan > model.headerRows)) return false
    for (let cellRow = row; cellRow < row + rowspan; cellRow += 1) {
      for (let cellColumn = column; cellColumn < column + colspan; cellColumn += 1) {
        const key = `${cellRow}:${cellColumn}`
        if (occupied.has(key)) return false
        occupied.add(key)
      }
    }
  }
  return true
}

function hasValidTableColumnTrackOrigins(model: Record<string, unknown>): boolean {
  const origins = model.columnTrackOrigins
  return origins === undefined || (
    Array.isArray(origins) &&
    origins.length === model.columns &&
    origins.every((origin) => origin === null || (
      Number.isInteger(origin) && (origin as number) >= 0
    ))
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
