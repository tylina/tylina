import type { SourceRange } from '@tylina/document-intelligence'

import type { SourceSelection } from './source-pane'

export interface SourceEditSurfaceRequest {
  range: SourceRange
  activation?: 'automatic-document-feedback'
  initialEdit?: {
    replacement: string
    selection: SourceSelection
  }
}

export type SourceEditSurfaceResolver = (request: SourceEditSurfaceRequest) => boolean
