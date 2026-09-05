import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type {
  DocumentArrowDirection,
  DocumentDeletionDirection,
  DocumentDeletionGranularity,
  DocumentMoveGranularity
} from '../editor/state'

export type DocumentTargetResolutionProvider = Pick<
  TylinaApi['documentIntelligence'],
  | 'documentTargetForSourceOffset'
  | 'documentTargetForVisualNavigation'
  | 'labelAttachTargetForSourceOffset'
  | 'prepareSourceEdit'
  | 'prepareSourceCommand'
  | 'renderedPositionsForSourceOffset'
  | 'renderedSelectionBoxesForSourceRange'
  | 'validateWorkspace'
>

export interface DocumentTargetResolutionController {
  cancelPendingDocumentCommands(): void
  hasPendingDocumentAction(): boolean
  runAfterPendingDocumentCommands(
    action: () => unknown,
    onSourceLens?: () => unknown
  ): void
  resolveDocumentTargetMove(
    direction: DocumentArrowDirection,
    granularity?: DocumentMoveGranularity,
    onSettled?: () => void
  ): void
  resolveDocumentSelectionMove(
    direction: DocumentArrowDirection,
    granularity?: DocumentMoveGranularity
  ): void
  resolveDocumentDeletion(
    direction: DocumentDeletionDirection,
    granularity?: DocumentDeletionGranularity
  ): void
  toggleDocumentInlineStyle(style: 'strong' | 'emph' | 'raw'): Promise<void>
  resolveLabelAttachTrigger(): Promise<void>
}
