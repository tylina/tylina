import type {
  DocumentSetupModel,
  PackagePrefixModel,
  MathConversionMode,
  MathPlacement,
  LinkEditorModel,
  MermaidEditorModel,
  TableEditorModel,
  TheorionBlockKind,
  TheorionVariant
} from '../index'

export interface VisualSourceRangeRequest {
  filePath: string
  startOffset: number
  endOffset: number
}

export interface PrepareMathInsertionRequest extends VisualSourceRangeRequest {
  latex: string
  placement: MathPlacement
  mathConversionMode?: MathConversionMode
}

export type TableEditorRangeRequest = VisualSourceRangeRequest

export interface PrepareTableEditRequest extends VisualSourceRangeRequest {
  model: TableEditorModel
}

export type MermaidEditorRangeRequest = VisualSourceRangeRequest

export interface PrepareMermaidEditRequest extends VisualSourceRangeRequest {
  model: MermaidEditorModel
}

export type LinkEditorRangeRequest = VisualSourceRangeRequest

export interface PrepareLinkEditRequest extends VisualSourceRangeRequest {
  model: LinkEditorModel
}

export interface PrepareDocumentSetupRequest {
  filePath: string
  model: DocumentSetupModel
}

export interface PreparePreambleInsertionRequest {
  filePath: string
  preamble: string
}

export interface PreparePackagePrefixRequest {
  filePath: string
  model: PackagePrefixModel
}

export interface InspectTheoremInsertionRequest extends VisualSourceRangeRequest {
  blockKind: TheorionBlockKind
  numbered: boolean
}

export interface PrepareTheoremInsertionRequest extends InspectTheoremInsertionRequest {
  variant?: TheorionVariant
}
