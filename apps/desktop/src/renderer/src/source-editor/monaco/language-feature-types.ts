export interface MonacoCompletionRange {
  startLineNumber: number
  startColumn: number
  endLineNumber: number
  endColumn: number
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

export interface MonacoPosition {
  lineNumber: number
  column: number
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
