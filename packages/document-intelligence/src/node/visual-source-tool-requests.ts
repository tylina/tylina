import type {
  ChecklistEditorModel,
  DocumentSetupModel,
  MathConversionMode,
  MathPlacement,
  MermaidEditorModel,
  TableEditorModel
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

export interface PrepareChecklistInsertionRequest extends VisualSourceRangeRequest {
  model: ChecklistEditorModel
}

export interface PrepareDocumentSetupRequest {
  filePath: string
  model: DocumentSetupModel
}
