export interface MonacoCompletionRange {
  startLineNumber: number
  startColumn: number
  endLineNumber: number
  endColumn: number
}

export type MonacoCompletionSuggestionRange =
  | MonacoCompletionRange
  | {
      insert: MonacoCompletionRange
      replace: MonacoCompletionRange
    }

export type MonacoCompletionSuggestionLabel =
  | string
  | {
      label: string
      detail?: string
      description?: string
    }

export interface MonacoCompletionItemKinds {
  class: number
  file: number
  function: number
  keyword: number
  method: number
  module: number
  property: number
  reference: number
  snippet: number
  text: number
  value: number
  variable: number
}

export interface MonacoCompletionItemInsertTextRules {
  insertAsSnippet: number
}

const SOURCE_EDITOR_LSP_COMPLETION_ITEM: unique symbol = Symbol(
  'sourceEditorLspCompletionItem'
)
const SOURCE_EDITOR_LSP_INLAY_HINT: unique symbol = Symbol('sourceEditorLspInlayHint')

export interface MonacoCompletionList {
  suggestions: MonacoCompletionSuggestion[]
  incomplete?: boolean
}

export interface MonacoCompletionSuggestion {
  label: MonacoCompletionSuggestionLabel
  kind: number
  insertText: string
  range: MonacoCompletionSuggestionRange
  detail?: string
  documentation?: MonacoMarkdownString
  sortText?: string
  filterText?: string
  insertTextRules?: number
  commitCharacters?: string[]
  additionalTextEdits?: MonacoTextEdit[]
  command?: MonacoCodeActionCommand
  [SOURCE_EDITOR_LSP_COMPLETION_ITEM]?: unknown
}

export interface MonacoHover {
  contents: MonacoMarkdownString[]
  range?: MonacoCompletionRange
}

export interface MonacoSignatureHelpResult {
  value: MonacoSignatureHelp
  dispose(): void
}

export interface MonacoSignatureHelp {
  signatures: MonacoSignatureInformation[]
  activeSignature: number
  activeParameter: number
}

export interface MonacoSignatureInformation {
  label: string
  documentation?: MonacoMarkdownString
  parameters: MonacoParameterInformation[]
  activeParameter?: number
}

export interface MonacoParameterInformation {
  label: string | [number, number]
  documentation?: MonacoMarkdownString
}

export interface MonacoDefinitionLink<Resource = string> {
  uri: Resource
  range: MonacoCompletionRange
  originSelectionRange?: MonacoCompletionRange
  targetSelectionRange?: MonacoCompletionRange
}

export interface MonacoReferenceLocation<Resource = string> {
  uri: Resource
  range: MonacoCompletionRange
}

export interface MonacoDocumentLinkList<Resource = string> {
  links: MonacoDocumentLink<Resource>[]
}

export interface MonacoDocumentLink<Resource = string> {
  range: MonacoCompletionRange
  url: Resource
  tooltip?: string
}

export interface MonacoColor {
  red: number
  green: number
  blue: number
  alpha: number
}

export interface MonacoColorInformation {
  range: MonacoCompletionRange
  color: MonacoColor
}

export interface MonacoColorPresentation {
  label: string
  textEdit?: MonacoTextEdit
  additionalTextEdits?: MonacoTextEdit[]
}

export interface MonacoFoldingRangeKinds<Kind = unknown> {
  comment: Kind
  imports: Kind
  region: Kind
}

export interface MonacoFoldingRange<Kind = unknown> {
  start: number
  end: number
  kind?: Kind
}

export interface MonacoInlayHintKinds<Kind = unknown> {
  type: Kind
  parameter: Kind
}

export interface MonacoPosition {
  lineNumber: number
  column: number
}

export type MonacoInlayHintLabel<Resource = string> =
  | string
  | MonacoInlayHintLabelPart<Resource>[]

export interface MonacoInlayHintLabelPart<Resource = string> {
  label: string
  tooltip?: MonacoMarkdownString
  command?: MonacoCodeActionCommand
  location?: MonacoInlayHintLocation<Resource>
}

export interface MonacoInlayHintLocation<Resource = string> {
  uri: Resource
  range: MonacoCompletionRange
}

export interface MonacoInlayHint<Kind = unknown, Resource = string> {
  label: MonacoInlayHintLabel<Resource>
  position: MonacoPosition
  kind?: Kind
  tooltip?: MonacoMarkdownString
  textEdits?: MonacoTextEdit[]
  paddingLeft?: boolean
  paddingRight?: boolean
  [SOURCE_EDITOR_LSP_INLAY_HINT]?: unknown
}

export interface MonacoInlayHintList<Kind = unknown, Resource = string> {
  hints: MonacoInlayHint<Kind, Resource>[]
  dispose(): void
}

export interface MonacoDocumentSymbol {
  name: string
  detail: string
  kind: number
  tags: number[]
  range: MonacoCompletionRange
  selectionRange: MonacoCompletionRange
  children?: MonacoDocumentSymbol[]
}

export interface MonacoDocumentHighlightKinds {
  text: number
  read: number
  write: number
}

export interface MonacoDocumentHighlight {
  range: MonacoCompletionRange
  kind: number
}

export interface MonacoSelectionRange {
  range: MonacoCompletionRange
}

export interface MonacoTextEdit {
  range: MonacoCompletionRange
  text: string
}

export interface MonacoPrepareRename {
  range: MonacoCompletionRange
  placeholder?: string
}

export interface MonacoCodeActionList<Resource = string> {
  actions: MonacoCodeAction<Resource>[]
  dispose(): void
}

export interface MonacoCodeAction<Resource = string> {
  title: string
  command?: MonacoCodeActionCommand
  edit?: MonacoWorkspaceEdit<Resource>
  kind?: string
  isPreferred?: boolean
  disabled?: string
}

export interface MonacoCodeActionCommand {
  id: string
  title: string
  arguments?: unknown[]
}

export interface MonacoWorkspaceEdit<Resource = string> {
  edits: MonacoWorkspaceTextEdit<Resource>[]
}

export interface MonacoWorkspaceTextEdit<Resource = string> {
  resource: Resource
  textEdit: {
    range: MonacoCompletionRange
    text: string
  }
  versionId: undefined
}

export interface MonacoMarkdownString {
  value: string
}

interface LspCompletionList {
  isIncomplete?: boolean
  items: LspCompletionItem[]
}

interface LspCompletionItem {
  label?: unknown
  kind?: unknown
  detail?: unknown
  documentation?: unknown
  insertText?: unknown
  sortText?: unknown
  filterText?: unknown
  insertTextFormat?: unknown
  commitCharacters?: unknown
  textEdit?: unknown
  additionalTextEdits?: unknown
  labelDetails?: unknown
  command?: unknown
}

export function createMonacoCompletionList({
  response,
  range,
  completionItemKinds,
  completionItemInsertTextRules
}: {
  response: unknown
  range: MonacoCompletionRange
  completionItemKinds: MonacoCompletionItemKinds
  completionItemInsertTextRules?: MonacoCompletionItemInsertTextRules
}): MonacoCompletionList {
  const lspList = parseLspCompletionList(response)
  const suggestions = lspList.items.flatMap((item) => {
    if (typeof item.label !== 'string') {
      return []
    }
    const textEdit = createMonacoCompletionTextEdit({ textEdit: item.textEdit })
    const additionalTextEdits = createMonacoTextEdits({
      response: item.additionalTextEdits
    })
    const command = createMonacoCommand(item.command)
    const commitCharacters = createMonacoCompletionCommitCharacters(item.commitCharacters)
    const insertText =
      textEdit?.text ?? (typeof item.insertText === 'string' ? item.insertText : item.label)
    const filterText = createMonacoCompletionFilterText({
      label: item.label,
      insertText,
      filterText: item.filterText
    })

    const suggestion: MonacoCompletionSuggestion = {
      label: createMonacoCompletionLabel({
        label: item.label,
        labelDetails: item.labelDetails
      }),
      kind: createMonacoCompletionItemKind(item.kind, completionItemKinds),
      insertText,
      range: textEdit?.range ?? range,
      ...(typeof item.detail === 'string' ? { detail: item.detail } : {}),
      ...(typeof item.sortText === 'string' ? { sortText: item.sortText } : {}),
      ...(filterText !== undefined ? { filterText } : {}),
      ...(item.insertTextFormat === 2 && completionItemInsertTextRules
        ? { insertTextRules: completionItemInsertTextRules.insertAsSnippet }
        : {}),
      ...(commitCharacters.length > 0 ? { commitCharacters } : {}),
      ...(additionalTextEdits.length > 0 ? { additionalTextEdits } : {}),
      ...(command ? { command } : {}),
      ...createOptionalDocumentation(item.documentation)
    }
    Object.defineProperty(suggestion, SOURCE_EDITOR_LSP_COMPLETION_ITEM, {
      value: item
    })

    return [suggestion]
  })

  return {
    suggestions,
    ...(lspList.isIncomplete ? { incomplete: true } : {})
  }
}

export function getMonacoCompletionLspItem(item: unknown): unknown | null {
  if (!isRecord(item) || !(SOURCE_EDITOR_LSP_COMPLETION_ITEM in item)) {
    return null
  }

  return item[SOURCE_EDITOR_LSP_COMPLETION_ITEM]
}

export function resolveMonacoCompletionSuggestion({
  suggestion,
  response,
  completionItemKinds,
  completionItemInsertTextRules
}: {
  suggestion: MonacoCompletionSuggestion
  response: unknown
  completionItemKinds: MonacoCompletionItemKinds
  completionItemInsertTextRules?: MonacoCompletionItemInsertTextRules
}): MonacoCompletionSuggestion {
  const resolved = createMonacoCompletionList({
    response: [response],
    range: createMonacoCompletionFallbackRange(suggestion.range),
    completionItemKinds,
    completionItemInsertTextRules
  }).suggestions[0]
  if (!resolved) {
    return suggestion
  }

  if (resolved.detail !== undefined) {
    suggestion.detail = resolved.detail
  }
  if (resolved.documentation !== undefined) {
    suggestion.documentation = resolved.documentation
  }
  if (resolved.commitCharacters !== undefined) {
    suggestion.commitCharacters = resolved.commitCharacters
  }
  if (resolved.additionalTextEdits !== undefined) {
    suggestion.additionalTextEdits = resolved.additionalTextEdits
  }
  if (resolved.command !== undefined) {
    suggestion.command = resolved.command
  }

  return suggestion
}

function createMonacoCompletionFallbackRange(
  range: MonacoCompletionSuggestionRange
): MonacoCompletionRange {
  if ('insert' in range) {
    return range.insert
  }

  return range
}

function createMonacoCompletionCommitCharacters(commitCharacters: unknown): string[] {
  if (!Array.isArray(commitCharacters)) {
    return []
  }

  return commitCharacters.filter(
    (commitCharacter): commitCharacter is string =>
      typeof commitCharacter === 'string' && commitCharacter.length > 0
  )
}

function createMonacoCompletionFilterText({
  label,
  insertText,
  filterText
}: {
  label: string
  insertText: string
  filterText: unknown
}): string | undefined {
  if (typeof filterText !== 'string') {
    return undefined
  }

  if (filterText.length === 0) {
    return filterText
  }

  const normalizedFilter = filterText.toLocaleLowerCase()
  const candidates = [label, insertText].map((value) => value.toLocaleLowerCase())
  if (
    candidates.some(
      (candidate) =>
        candidate.includes(normalizedFilter) || normalizedFilter.includes(candidate)
    )
  ) {
    return filterText
  }

  const filterCanBroadenAsciiMatching = /[A-Za-z0-9_:-]/u.test(filterText)
  const candidateUsesAsciiMatching = candidates.some((candidate) =>
    /[A-Za-z0-9_:-]/u.test(candidate)
  )
  return filterCanBroadenAsciiMatching || !candidateUsesAsciiMatching ? filterText : undefined
}

export function createMonacoHover({
  response,
  range
}: {
  response: unknown
  range: MonacoCompletionRange | undefined
}): MonacoHover | null {
  const contents = parseHoverContents(response)
  if (contents.length === 0) {
    return null
  }

  return {
    contents,
    ...(range ? { range } : {})
  }
}

export function createMonacoSignatureHelp({
  response
}: {
  response: unknown
}): MonacoSignatureHelpResult | null {
  if (!isRecord(response) || !Array.isArray(response.signatures)) {
    return null
  }

  const signatures = response.signatures.flatMap((signature) => {
    const monacoSignature = createMonacoSignatureInformation(signature)
    return monacoSignature ? [monacoSignature] : []
  })
  if (signatures.length === 0) {
    return null
  }

  return {
    value: {
      signatures,
      activeSignature: createNonNegativeInteger(response.activeSignature, 0),
      activeParameter: createNonNegativeInteger(response.activeParameter, 0)
    },
    dispose() {}
  }
}

export function createMonacoDefinitionLinks<Resource = string>({
  response,
  createResource
}: {
  response: unknown
  createResource: (uri: string) => Resource
}): MonacoDefinitionLink<Resource>[] {
  return parseLspDefinitionTargets(response).flatMap((target) => {
    const definitionLink = createMonacoDefinitionLink({ target, createResource })
    return definitionLink ? [definitionLink] : []
  })
}

export function createMonacoReferenceLocations<Resource = string>({
  response,
  createResource
}: {
  response: unknown
  createResource: (uri: string) => Resource
}): MonacoReferenceLocation<Resource>[] {
  return parseLspReferenceLocations(response).flatMap((location) => {
    const referenceLocation = createMonacoReferenceLocation({ location, createResource })
    return referenceLocation ? [referenceLocation] : []
  })
}

export function createMonacoDocumentLinks<Resource = string>({
  response,
  createResource
}: {
  response: unknown
  createResource: (uri: string) => Resource
}): MonacoDocumentLinkList<Resource> {
  const links = parseLspDocumentLinks(response).flatMap((link) => {
    const monacoLink = createMonacoDocumentLink({ link, createResource })
    return monacoLink ? [monacoLink] : []
  })

  return { links }
}

export function createMonacoDocumentColors({
  response
}: {
  response: unknown
}): MonacoColorInformation[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((info) => {
    const monacoColor = createMonacoDocumentColor({ info })
    return monacoColor ? [monacoColor] : []
  })
}

export function createMonacoColorPresentations({
  response
}: {
  response: unknown
}): MonacoColorPresentation[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((presentation) => {
    const monacoPresentation = createMonacoColorPresentation({ presentation })
    return monacoPresentation ? [monacoPresentation] : []
  })
}

export function createMonacoFoldingRanges<Kind>({
  response,
  foldingRangeKinds
}: {
  response: unknown
  foldingRangeKinds: MonacoFoldingRangeKinds<Kind>
}): MonacoFoldingRange<Kind>[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((range) => {
    const monacoRange = createMonacoFoldingRange({ range, foldingRangeKinds })
    return monacoRange ? [monacoRange] : []
  })
}

export function createMonacoInlayHints<Kind, Resource = string>({
  response,
  inlayHintKinds,
  createResource
}: {
  response: unknown
  inlayHintKinds: MonacoInlayHintKinds<Kind>
  createResource: (uri: string) => Resource
}): MonacoInlayHintList<Kind, Resource> {
  const hints = Array.isArray(response)
    ? response.flatMap((hint) => {
        const monacoHint = createMonacoInlayHint({
          hint,
          inlayHintKinds,
          createResource
        })
        return monacoHint ? [monacoHint] : []
      })
    : []

  return {
    hints,
    dispose() {}
  }
}

export function getMonacoInlayHintLspItem(item: unknown): unknown | null {
  if (!isRecord(item) || !(SOURCE_EDITOR_LSP_INLAY_HINT in item)) {
    return null
  }

  return item[SOURCE_EDITOR_LSP_INLAY_HINT]
}

export function resolveMonacoInlayHint<Kind, Resource = string>({
  hint,
  response,
  inlayHintKinds,
  createResource
}: {
  hint: MonacoInlayHint<Kind, Resource>
  response: unknown
  inlayHintKinds: MonacoInlayHintKinds<Kind>
  createResource: (uri: string) => Resource
}): MonacoInlayHint<Kind, Resource> {
  const resolved = createMonacoInlayHints({
    response: [response],
    inlayHintKinds,
    createResource
  }).hints[0]
  if (!resolved) {
    return hint
  }

  hint.label = resolved.label
  hint.position = resolved.position
  if (resolved.kind !== undefined) {
    hint.kind = resolved.kind
  }
  if (resolved.tooltip !== undefined) {
    hint.tooltip = resolved.tooltip
  }
  if (resolved.textEdits !== undefined) {
    hint.textEdits = resolved.textEdits
  }
  if (resolved.paddingLeft !== undefined) {
    hint.paddingLeft = resolved.paddingLeft
  }
  if (resolved.paddingRight !== undefined) {
    hint.paddingRight = resolved.paddingRight
  }

  return hint
}

export function createMonacoDocumentSymbols({
  response
}: {
  response: unknown
}): MonacoDocumentSymbol[] {
  return parseLspDocumentSymbols(response).flatMap((symbol) => {
    const documentSymbol = createMonacoDocumentSymbol(symbol)
    return documentSymbol ? [documentSymbol] : []
  })
}

export function createMonacoDocumentHighlights({
  response,
  documentHighlightKinds
}: {
  response: unknown
  documentHighlightKinds: MonacoDocumentHighlightKinds
}): MonacoDocumentHighlight[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((highlight) => {
    const monacoHighlight = createMonacoDocumentHighlight({
      highlight,
      documentHighlightKinds
    })
    return monacoHighlight ? [monacoHighlight] : []
  })
}

export function createMonacoSelectionRanges({
  response
}: {
  response: unknown
}): MonacoSelectionRange[][] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.map(createMonacoSelectionRangeChain)
}

export function createMonacoPrepareRename({
  response
}: {
  response: unknown
}): MonacoPrepareRename | null {
  const responseRecord = isRecord(response) ? response : null
  const range = createMonacoRangeFromLspRange(responseRecord?.range ?? response)
  if (!range) {
    return null
  }

  return {
    range,
    ...(typeof responseRecord?.placeholder === 'string'
      ? { placeholder: responseRecord.placeholder }
      : {})
  }
}

export function createMonacoTextEdits({ response }: { response: unknown }): MonacoTextEdit[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((textEdit) => {
    const monacoTextEdit = createMonacoTextEdit({ textEdit })
    return monacoTextEdit ? [monacoTextEdit] : []
  })
}

export function createMonacoCodeActionList<Resource = string>({
  response,
  createResource
}: {
  response: unknown
  createResource: (uri: string) => Resource
}): MonacoCodeActionList<Resource> {
  const actions = parseLspCodeActions(response).flatMap((action) => {
    const monacoAction = createMonacoCodeAction({ action, createResource })
    return monacoAction ? [monacoAction] : []
  })

  return {
    actions,
    dispose() {}
  }
}

export function createMonacoWorkspaceEdit<Resource>({
  edit,
  createResource
}: {
  edit: unknown
  createResource: (uri: string) => Resource
}): MonacoWorkspaceEdit<Resource> | null {
  if (!isRecord(edit)) {
    return null
  }

  const edits = [
    ...createMonacoWorkspaceTextEditsFromChanges({
      changes: edit.changes,
      createResource
    }),
    ...createMonacoWorkspaceTextEditsFromDocumentChanges({
      documentChanges: edit.documentChanges,
      createResource
    })
  ]

  return edits.length > 0 ? { edits } : null
}

function parseLspCompletionList(response: unknown): LspCompletionList {
  if (Array.isArray(response)) {
    return { items: response as LspCompletionItem[] }
  }

  if (isRecord(response) && Array.isArray(response.items)) {
    return {
      isIncomplete: response.isIncomplete === true,
      items: response.items as LspCompletionItem[]
    }
  }

  return { items: [] }
}

function parseLspCodeActions(response: unknown): Record<string, unknown>[] {
  return Array.isArray(response) ? response.filter(isRecord) : []
}

function parseLspDefinitionTargets(response: unknown): Record<string, unknown>[] {
  if (Array.isArray(response)) {
    return response.filter(isRecord)
  }

  return isRecord(response) ? [response] : []
}

function parseLspReferenceLocations(response: unknown): Record<string, unknown>[] {
  return Array.isArray(response) ? response.filter(isRecord) : []
}

function parseLspDocumentLinks(response: unknown): Record<string, unknown>[] {
  return Array.isArray(response) ? response.filter(isRecord) : []
}

function parseLspDocumentSymbols(response: unknown): Record<string, unknown>[] {
  return Array.isArray(response) ? response.filter(isRecord) : []
}

function createMonacoDefinitionLink<Resource>({
  target,
  createResource
}: {
  target: Record<string, unknown>
  createResource: (uri: string) => Resource
}): MonacoDefinitionLink<Resource> | null {
  if (typeof target.targetUri === 'string') {
    const range = createMonacoRangeFromLspRange(target.targetRange)
    if (!range) {
      return null
    }

    const targetSelectionRange = createMonacoRangeFromLspRange(target.targetSelectionRange)
    const originSelectionRange = createMonacoRangeFromLspRange(target.originSelectionRange)
    return {
      uri: createResource(target.targetUri),
      range,
      ...(targetSelectionRange ? { targetSelectionRange } : {}),
      ...(originSelectionRange ? { originSelectionRange } : {})
    }
  }

  if (typeof target.uri !== 'string') {
    return null
  }

  const range = createMonacoRangeFromLspRange(target.range)
  return range
    ? {
        uri: createResource(target.uri),
        range
      }
    : null
}

function createMonacoDocumentSymbol(symbol: Record<string, unknown>): MonacoDocumentSymbol | null {
  if (typeof symbol.name !== 'string') {
    return null
  }

  const range = createMonacoRangeFromLspRange(symbol.range)
  const selectionRange = createMonacoRangeFromLspRange(symbol.selectionRange)
  if (!range || !selectionRange) {
    return null
  }

  const children = Array.isArray(symbol.children)
    ? symbol.children
        .filter(isRecord)
        .flatMap((child) => {
          const documentSymbol = createMonacoDocumentSymbol(child)
          return documentSymbol ? [documentSymbol] : []
        })
    : []

  return {
    name: symbol.name,
    detail: typeof symbol.detail === 'string' ? symbol.detail : '',
    kind: createMonacoDocumentSymbolKind(symbol.kind),
    tags: Array.isArray(symbol.tags)
      ? symbol.tags.filter((tag): tag is number => Number.isInteger(tag))
      : [],
    range,
    selectionRange,
    ...(children.length > 0 ? { children } : {})
  }
}

function createMonacoDocumentSymbolKind(lspKind: unknown): number {
  if (Number.isInteger(lspKind) && typeof lspKind === 'number' && lspKind >= 1 && lspKind <= 26) {
    return lspKind - 1
  }

  return 12
}

function createMonacoDocumentHighlight({
  highlight,
  documentHighlightKinds
}: {
  highlight: unknown
  documentHighlightKinds: MonacoDocumentHighlightKinds
}): MonacoDocumentHighlight | null {
  if (!isRecord(highlight)) {
    return null
  }

  const range = createMonacoRangeFromLspRange(highlight.range)
  if (!range) {
    return null
  }

  return {
    range,
    kind: createMonacoDocumentHighlightKind(highlight.kind, documentHighlightKinds)
  }
}

function createMonacoDocumentHighlightKind(
  lspKind: unknown,
  documentHighlightKinds: MonacoDocumentHighlightKinds
): number {
  switch (lspKind) {
    case 2:
      return documentHighlightKinds.read
    case 3:
      return documentHighlightKinds.write
    default:
      return documentHighlightKinds.text
  }
}

function createMonacoSelectionRangeChain(selectionRange: unknown): MonacoSelectionRange[] {
  if (!isRecord(selectionRange)) {
    return []
  }

  const firstRange = createMonacoRangeFromLspRange(selectionRange.range)
  if (!firstRange) {
    return []
  }

  const chain: MonacoSelectionRange[] = [{ range: firstRange }]
  let current = selectionRange.parent
  while (isRecord(current)) {
    const range = createMonacoRangeFromLspRange(current.range)
    if (!range) {
      break
    }

    chain.push({ range })
    current = current.parent
  }

  return chain
}

function createMonacoReferenceLocation<Resource>({
  location,
  createResource
}: {
  location: Record<string, unknown>
  createResource: (uri: string) => Resource
}): MonacoReferenceLocation<Resource> | null {
  if (typeof location.uri !== 'string') {
    return null
  }

  const range = createMonacoRangeFromLspRange(location.range)
  return range
    ? {
        uri: createResource(location.uri),
        range
      }
    : null
}

function createMonacoDocumentLink<Resource>({
  link,
  createResource
}: {
  link: Record<string, unknown>
  createResource: (uri: string) => Resource
}): MonacoDocumentLink<Resource> | null {
  if (typeof link.target !== 'string') {
    return null
  }

  const range = createMonacoRangeFromLspRange(link.range)
  if (!range) {
    return null
  }

  return {
    range,
    url: createResource(link.target),
    ...(typeof link.tooltip === 'string' ? { tooltip: link.tooltip } : {})
  }
}

function createMonacoDocumentColor({
  info
}: {
  info: unknown
}): MonacoColorInformation | null {
  if (!isRecord(info)) {
    return null
  }

  const range = createMonacoRangeFromLspRange(info.range)
  const color = createMonacoColor(info.color)
  if (!range || !color) {
    return null
  }

  return { range, color }
}

function createMonacoColor(color: unknown): MonacoColor | null {
  if (!isRecord(color)) {
    return null
  }

  if (
    !isUnitIntervalNumber(color.red) ||
    !isUnitIntervalNumber(color.green) ||
    !isUnitIntervalNumber(color.blue) ||
    !isUnitIntervalNumber(color.alpha)
  ) {
    return null
  }

  return {
    red: color.red,
    green: color.green,
    blue: color.blue,
    alpha: color.alpha
  }
}

function createMonacoColorPresentation({
  presentation
}: {
  presentation: unknown
}): MonacoColorPresentation | null {
  if (!isRecord(presentation) || typeof presentation.label !== 'string') {
    return null
  }

  const textEdit = createMonacoTextEdit({ textEdit: presentation.textEdit })
  const additionalTextEdits = createMonacoTextEdits({
    response: presentation.additionalTextEdits
  })
  return {
    label: presentation.label,
    ...(textEdit ? { textEdit } : {}),
    ...(additionalTextEdits.length > 0 ? { additionalTextEdits } : {})
  }
}

function createMonacoFoldingRange<Kind>({
  range,
  foldingRangeKinds
}: {
  range: unknown
  foldingRangeKinds: MonacoFoldingRangeKinds<Kind>
}): MonacoFoldingRange<Kind> | null {
  if (!isRecord(range)) {
    return null
  }

  if (
    typeof range.startLine !== 'number' ||
    !Number.isInteger(range.startLine) ||
    range.startLine < 0 ||
    typeof range.endLine !== 'number' ||
    !Number.isInteger(range.endLine) ||
    range.endLine < range.startLine
  ) {
    return null
  }

  const monacoRange: MonacoFoldingRange<Kind> = {
    start: range.startLine + 1,
    end: range.endLine + 1
  }
  const kind = createMonacoFoldingRangeKind(range.kind, foldingRangeKinds)
  if (kind !== null) {
    monacoRange.kind = kind
  }
  return monacoRange
}

function createMonacoFoldingRangeKind<Kind>(
  kind: unknown,
  foldingRangeKinds: MonacoFoldingRangeKinds<Kind>
): Kind | null {
  switch (kind) {
    case 'comment':
      return foldingRangeKinds.comment
    case 'imports':
      return foldingRangeKinds.imports
    case 'region':
      return foldingRangeKinds.region
    default:
      return null
  }
}

function createMonacoInlayHint<Kind, Resource>({
  hint,
  inlayHintKinds,
  createResource
}: {
  hint: unknown
  inlayHintKinds: MonacoInlayHintKinds<Kind>
  createResource: (uri: string) => Resource
}): MonacoInlayHint<Kind, Resource> | null {
  if (!isRecord(hint)) {
    return null
  }

  const position = createMonacoPositionFromLspPosition(hint.position)
  const label = createMonacoInlayHintLabel({
    label: hint.label,
    createResource
  })
  if (!position || !label) {
    return null
  }

  const monacoHint: MonacoInlayHint<Kind, Resource> = {
    position,
    label
  }
  const kind = createMonacoInlayHintKind(hint.kind, inlayHintKinds)
  if (kind !== null) {
    monacoHint.kind = kind
  }

  const tooltip = createMarkdownString(hint.tooltip)
  if (tooltip) {
    monacoHint.tooltip = tooltip
  }

  const textEdits = createMonacoTextEdits({ response: hint.textEdits })
  if (textEdits.length > 0) {
    monacoHint.textEdits = textEdits
  }

  if (typeof hint.paddingLeft === 'boolean') {
    monacoHint.paddingLeft = hint.paddingLeft
  }

  if (typeof hint.paddingRight === 'boolean') {
    monacoHint.paddingRight = hint.paddingRight
  }

  Object.defineProperty(monacoHint, SOURCE_EDITOR_LSP_INLAY_HINT, {
    value: hint
  })

  return monacoHint
}

function createMonacoInlayHintLabel<Resource>({
  label,
  createResource
}: {
  label: unknown
  createResource: (uri: string) => Resource
}): MonacoInlayHintLabel<Resource> | null {
  if (typeof label === 'string') {
    return label
  }

  if (!Array.isArray(label)) {
    return null
  }

  const parts = label.flatMap((part) => {
    const monacoPart = createMonacoInlayHintLabelPart({ part, createResource })
    return monacoPart ? [monacoPart] : []
  })
  return parts.length > 0 ? parts : null
}

function createMonacoInlayHintLabelPart<Resource>({
  part,
  createResource
}: {
  part: unknown
  createResource: (uri: string) => Resource
}): MonacoInlayHintLabelPart<Resource> | null {
  if (!isRecord(part) || typeof part.value !== 'string') {
    return null
  }

  const tooltip = createMarkdownString(part.tooltip)
  const command = createMonacoCommand(part.command)
  const location = createMonacoInlayHintLocation({
    location: part.location,
    createResource
  })

  return {
    label: part.value,
    ...(tooltip ? { tooltip } : {}),
    ...(command ? { command } : {}),
    ...(location ? { location } : {})
  }
}

function createMonacoInlayHintLocation<Resource>({
  location,
  createResource
}: {
  location: unknown
  createResource: (uri: string) => Resource
}): MonacoInlayHintLocation<Resource> | null {
  if (!isRecord(location) || typeof location.uri !== 'string') {
    return null
  }

  const range = createMonacoRangeFromLspRange(location.range)
  return range
    ? {
        uri: createResource(location.uri),
        range
      }
    : null
}

function createMonacoInlayHintKind<Kind>(
  kind: unknown,
  inlayHintKinds: MonacoInlayHintKinds<Kind>
): Kind | null {
  switch (kind) {
    case 1:
      return inlayHintKinds.type
    case 2:
      return inlayHintKinds.parameter
    default:
      return null
  }
}

function createMonacoCodeAction<Resource>({
  action,
  createResource
}: {
  action: Record<string, unknown>
  createResource: (uri: string) => Resource
}): MonacoCodeAction<Resource> | null {
  if (typeof action.title !== 'string') {
    return null
  }

  const command = createMonacoCodeActionCommand(action)
  const edit = createMonacoWorkspaceEdit({ edit: action.edit, createResource })
  if (!command && !edit) {
    return null
  }

  return {
    title: action.title,
    ...(command ? { command } : {}),
    ...(edit ? { edit } : {}),
    ...(typeof action.kind === 'string' ? { kind: action.kind } : {}),
    ...(action.isPreferred === true ? { isPreferred: true } : {}),
    ...createOptionalDisabledReason(action.disabled)
  }
}

function createMonacoCodeActionCommand(
  action: Record<string, unknown>
): MonacoCodeActionCommand | null {
  const command = action.command
  if (typeof command === 'string') {
    return {
      id: command,
      title: typeof action.title === 'string' ? action.title : command,
      ...(Array.isArray(action.arguments) ? { arguments: action.arguments } : {})
    }
  }

  return createMonacoCommand(command)
}

function createMonacoCommand(command: unknown): MonacoCodeActionCommand | null {
  if (!isRecord(command) || typeof command.command !== 'string') {
    return null
  }

  return {
    id: command.command,
    title: typeof command.title === 'string' ? command.title : command.command,
    ...(Array.isArray(command.arguments) ? { arguments: command.arguments } : {})
  }
}

function createMonacoWorkspaceTextEditsFromChanges<Resource>({
  changes,
  createResource
}: {
  changes: unknown
  createResource: (uri: string) => Resource
}): MonacoWorkspaceTextEdit<Resource>[] {
  if (!isRecord(changes)) {
    return []
  }

  return Object.entries(changes).flatMap(([uri, textEdits]) => {
    if (!Array.isArray(textEdits)) {
      return []
    }

    return textEdits.flatMap((textEdit) => {
      const monacoTextEdit = createMonacoWorkspaceTextEdit({
        resource: createResource(uri),
        textEdit
      })
      return monacoTextEdit ? [monacoTextEdit] : []
    })
  })
}

function createMonacoWorkspaceTextEditsFromDocumentChanges<Resource>({
  documentChanges,
  createResource
}: {
  documentChanges: unknown
  createResource: (uri: string) => Resource
}): MonacoWorkspaceTextEdit<Resource>[] {
  if (!Array.isArray(documentChanges)) {
    return []
  }

  return documentChanges.flatMap((documentChange) => {
    if (!isRecord(documentChange) || !isRecord(documentChange.textDocument)) {
      return []
    }

    const uri = documentChange.textDocument.uri
    if (typeof uri !== 'string' || !Array.isArray(documentChange.edits)) {
      return []
    }

    return documentChange.edits.flatMap((textEdit) => {
      const monacoTextEdit = createMonacoWorkspaceTextEdit({
        resource: createResource(uri),
        textEdit
      })
      return monacoTextEdit ? [monacoTextEdit] : []
    })
  })
}

function createMonacoWorkspaceTextEdit<Resource>({
  resource,
  textEdit
}: {
  resource: Resource
  textEdit: unknown
}): MonacoWorkspaceTextEdit<Resource> | null {
  if (!isRecord(textEdit) || typeof textEdit.newText !== 'string') {
    return null
  }

  const range = createMonacoRangeFromLspRange(textEdit.range)
  if (!range) {
    return null
  }

  return {
    resource,
    textEdit: createMonacoTextEditFromRange({ range, text: textEdit.newText }),
    versionId: undefined
  }
}

function createMonacoTextEdit({
  textEdit
}: {
  textEdit: unknown
}): MonacoTextEdit | null {
  if (!isRecord(textEdit) || typeof textEdit.newText !== 'string') {
    return null
  }

  const range = createMonacoRangeFromLspRange(textEdit.range)
  return range ? createMonacoTextEditFromRange({ range, text: textEdit.newText }) : null
}

function createMonacoSignatureInformation(
  signature: unknown
): MonacoSignatureInformation | null {
  if (!isRecord(signature) || typeof signature.label !== 'string') {
    return null
  }

  const parameters = Array.isArray(signature.parameters)
    ? signature.parameters.flatMap((parameter) => {
        const monacoParameter = createMonacoParameterInformation(parameter)
        return monacoParameter ? [monacoParameter] : []
      })
    : []
  const documentation = createMarkdownString(signature.documentation)
  const activeParameter =
    typeof signature.activeParameter === 'number' &&
    Number.isInteger(signature.activeParameter) &&
    signature.activeParameter >= 0
      ? signature.activeParameter
      : undefined

  return {
    label: signature.label,
    ...(documentation ? { documentation } : {}),
    parameters,
    ...(activeParameter !== undefined ? { activeParameter } : {})
  }
}

function createMonacoParameterInformation(
  parameter: unknown
): MonacoParameterInformation | null {
  if (!isRecord(parameter)) {
    return null
  }

  const label = createMonacoParameterLabel(parameter.label)
  if (!label) {
    return null
  }

  const documentation = createMarkdownString(parameter.documentation)
  return {
    label,
    ...(documentation ? { documentation } : {})
  }
}

function createMonacoParameterLabel(label: unknown): MonacoParameterInformation['label'] | null {
  if (typeof label === 'string') {
    return label
  }

  if (
    Array.isArray(label) &&
    label.length === 2 &&
    label.every((value): value is number => Number.isInteger(value) && value >= 0)
  ) {
    return [label[0], label[1]]
  }

  return null
}

function createMonacoCompletionLabel({
  label,
  labelDetails
}: {
  label: string
  labelDetails: unknown
}): MonacoCompletionSuggestionLabel {
  if (!isRecord(labelDetails)) {
    return label
  }

  const detail = typeof labelDetails.detail === 'string' ? labelDetails.detail : undefined
  const description =
    typeof labelDetails.description === 'string' ? labelDetails.description : undefined
  if (detail === undefined && description === undefined) {
    return label
  }

  return {
    label,
    ...(detail !== undefined ? { detail } : {}),
    ...(description !== undefined ? { description } : {})
  }
}

function createMonacoCompletionTextEdit({
  textEdit
}: {
  textEdit: unknown
}): { range: MonacoCompletionSuggestionRange; text: string } | null {
  if (!isRecord(textEdit) || typeof textEdit.newText !== 'string') {
    return null
  }

  const range = createMonacoRangeFromLspRange(textEdit.range)
  if (range) {
    return { range, text: textEdit.newText }
  }

  const insert = createMonacoRangeFromLspRange(textEdit.insert)
  const replace = createMonacoRangeFromLspRange(textEdit.replace)
  return insert && replace
    ? {
        range: { insert, replace },
        text: textEdit.newText
      }
    : null
}

function createMonacoTextEditFromRange({
  range,
  text
}: {
  range: MonacoCompletionRange
  text: string
}): MonacoTextEdit {
  return {
    range,
    text
  }
}

function createMonacoRangeFromLspRange(range: unknown): MonacoCompletionRange | null {
  if (!isRecord(range) || !isRecord(range.start) || !isRecord(range.end)) {
    return null
  }

  if (
    typeof range.start.line !== 'number' ||
    typeof range.start.character !== 'number' ||
    typeof range.end.line !== 'number' ||
    typeof range.end.character !== 'number'
  ) {
    return null
  }

  return {
    startLineNumber: range.start.line + 1,
    startColumn: range.start.character + 1,
    endLineNumber: range.end.line + 1,
    endColumn: range.end.character + 1
  }
}

function createMonacoPositionFromLspPosition(position: unknown): MonacoPosition | null {
  if (!isRecord(position)) {
    return null
  }

  if (
    typeof position.line !== 'number' ||
    !Number.isInteger(position.line) ||
    position.line < 0 ||
    typeof position.character !== 'number' ||
    !Number.isInteger(position.character) ||
    position.character < 0
  ) {
    return null
  }

  return {
    lineNumber: position.line + 1,
    column: position.character + 1
  }
}

function createOptionalDisabledReason(
  disabled: unknown
): { disabled: string } | Record<string, never> {
  if (!isRecord(disabled) || typeof disabled.reason !== 'string') {
    return {}
  }

  return { disabled: disabled.reason }
}

function createNonNegativeInteger(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : fallback
}

function createMonacoCompletionItemKind(
  lspKind: unknown,
  completionItemKinds: MonacoCompletionItemKinds
): number {
  switch (lspKind) {
    case 2:
      return completionItemKinds.method
    case 3:
    case 4:
      return completionItemKinds.function
    case 5:
    case 10:
      return completionItemKinds.property
    case 6:
      return completionItemKinds.variable
    case 7:
      return completionItemKinds.class
    case 9:
      return completionItemKinds.module
    case 12:
      return completionItemKinds.value
    case 14:
      return completionItemKinds.keyword
    case 15:
      return completionItemKinds.snippet
    case 17:
      return completionItemKinds.file
    case 18:
      return completionItemKinds.reference
    default:
      return completionItemKinds.text
  }
}

function createOptionalDocumentation(
  documentation: unknown
): { documentation: MonacoMarkdownString } | Record<string, never> {
  const markdown = createMarkdownString(documentation)
  return markdown ? { documentation: markdown } : {}
}

function parseHoverContents(response: unknown): MonacoMarkdownString[] {
  if (!isRecord(response) || response.contents === undefined || response.contents === null) {
    return []
  }

  const rawContents = Array.isArray(response.contents)
    ? response.contents
    : [response.contents]

  return rawContents.flatMap((content) => {
    const markdown = createMarkdownString(content)
    return markdown ? [markdown] : []
  })
}

function createMarkdownString(value: unknown): MonacoMarkdownString | null {
  if (typeof value === 'string') {
    return value.length > 0 ? { value } : null
  }

  if (!isRecord(value)) {
    return null
  }

  if (typeof value.value === 'string') {
    if (typeof value.language === 'string' && value.language.length > 0) {
      return {
        value: `\`\`\`${value.language}\n${value.value}\n\`\`\``
      }
    }
    return value.value.length > 0 ? { value: value.value } : null
  }

  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isUnitIntervalNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
}
