import type {
  ClipboardEvent as ReactClipboardEvent,
  CompositionEvent as ReactCompositionEvent,
  FormEvent as ReactFormEvent,
  KeyboardEvent,
  ReactNode
} from 'react'
import type {
  DocumentContext,
  DocumentLinkTarget,
  SourceCommandKind
} from '@tylina/document-intelligence'

import type { IncrementalSvgFrame } from '@tylina/editor-host/document-intelligence'
import type { AppLocale } from '@tylina/editor-host/locale'
import type {
  WorkspaceAgentSkillId
} from '@tylina/editor-host/workspace-agent-skills'
import type { ContentInputFormat, ContentPasteSession } from '../clipboard/content-import-model'
import type {
  DocumentCopyChoice,
  DocumentCopySession
} from '../clipboard/document-copy-model'
import type { EditorCompileQueueRequest } from '../compile/flow'
import type {
  DocumentArrowDirection,
  DocumentWhitespaceHint,
  EditorState,
  IncrementalSvgRenderStateResult
} from '../editor/state'
import type { SourceEditorDiagnosticMarker } from '../source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { SourceLensLanguageContext } from '../source-lens/language-context'
import type { SourceLensDraft, SourceLensHistoryRequest } from '../source-lens/model'
import type { DocumentBlockContextAction } from './context-chrome'
import type { ActiveWhitespaceHintDisplay } from './preview-overlays'
import type { DocumentScrollAlignment } from './scroll'
import type { SelectedVisualStructure, SelectionFormatCommand } from './selection-toolbar'
import type { DocumentContextChromeTarget } from './use-document-context-chrome'
import type { DocumentPointerPagePoint } from './use-document-context-pointer'
import type { DocumentLinkEditorTarget } from './use-document-link-editor'
import type { DocumentFindOverlayBox } from './find/use-document-find'
import type { QuickInsertInvocation } from '../quick-insert/model'
import type {
  DocumentFunctionArgumentEditor
} from './use-document-function-argument-editor'
import type { SlidesModeController } from './slides-mode'
import type { SlidesWorkspaceModel } from './slides-workspace'

export interface PreviewPagePoint extends DocumentPointerPagePoint {}

export interface PreviewPagePointerPoint extends PreviewPagePoint {
  clientPoint: { x: number; y: number }
  shiftKey: boolean
}

export interface IncrementalSvgRenderJob {
  request: EditorCompileQueueRequest
  frame: IncrementalSvgFrame
}

export class IncrementalSvgRenderInterruptedError extends Error {
  constructor() {
    super('Incremental SVG rendering was interrupted before acknowledgement')
    this.name = 'IncrementalSvgRenderInterruptedError'
  }
}

export interface PreviewPaneProps {
  svgPages: EditorState['preview']['svgPages']
  slidesModeController?: SlidesModeController<EditorState['preview']['svgPages'][number]>
  slidesWorkspace?: SlidesWorkspaceModel
  slidesModeEnabled?: boolean
  slidesModePresenterAvailable?: boolean
  onEnterSlidesPresenter?: (pageOrdinal: number) => void
  onExitSlidesMode?: () => void
  documentWhitespaceHint: DocumentWhitespaceHint | null
  documentBlankLineInsertionActive?: boolean
  whitespaceHintDisplay: ActiveWhitespaceHintDisplay | null
  documentPreambleArea?: ReactNode
  documentFindPanel?: ReactNode
  documentFindOverlayBoxes?: DocumentFindOverlayBox[]
  selectedRenderedPositions: EditorState['selectedRenderedPositions']
  presentedRenderedPositions?: EditorState['selectedRenderedPositions']
  selectedRenderedSelectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  presentedRenderedSelectionBoxes?: EditorState['selectedRenderedSelectionBoxes']
  documentNodePreviewBoxes?: EditorState['selectedRenderedSelectionBoxes']
  externalEditTransitionBoxes?: EditorState['selectedRenderedSelectionBoxes']
  externalEditTransitionPhase?: 'remove' | 'add' | null
  externalEditTransitionRevealKey?: string | null
  externalEditTransitionMotionKey?: string | null
  caretMappingPending?: boolean
  caretPresentationKey?: string | null
  selectionMappingPending?: boolean
  showSelectionSummary?: boolean
  renderedFeedbackScrollAlignment?: DocumentScrollAlignment
  renderedFeedbackRevealKey?: string | null
  sourceLensDraft: SourceLensDraft | null
  sourceLensHistoryRequest?: SourceLensHistoryRequest | null
  sourceLensPendingFinish?: boolean
  sourceLensOwnedToolActive?: boolean
  contentPasteSession?: ContentPasteSession | null
  documentCopySession?: DocumentCopySession | null
  locale?: AppLocale
  preserveInputBridgePlacement?: boolean
  documentFocusRequest?: number
  canCommitSourceLensDraft: boolean
  canOpenSourceLens: boolean
  sourceLensLanguageContext: SourceLensLanguageContext | null
  isSourceLensLanguageServiceDocumentSynced: boolean
  sourceEditorLanguageServiceSession: SourceEditorLanguageServiceSession | null
  sourceEditorDiagnosticMarkers: SourceEditorDiagnosticMarker[]
  previewKind: EditorState['preview']['kind']
  compileStatus: EditorState['compileStatus']
  compileError: string | null
  incrementalSvgRenderJob?: IncrementalSvgRenderJob | null
  onIncrementalSvgRenderResult?: (
    request: EditorCompileQueueRequest,
    result: IncrementalSvgRenderStateResult
  ) => void
  onIncrementalSvgRenderError?: (
    request: EditorCompileQueueRequest,
    error: unknown
  ) => void
  onIncrementalSvgRendererReset?: () => void
  onPagePoint?: (hit: PreviewPagePoint) => void
  onPageFollowLink?: (hit: PreviewPagePoint) => Promise<DocumentLinkTarget | null>
  onPageDragStart?: (hit: PreviewPagePointerPoint) => void
  onPageDragMove?: (hit: PreviewPagePointerPoint) => void
  onPageDragEnd?: (hit: PreviewPagePointerPoint) => Promise<void>
  onPageDragCancel?: () => void
  onPageDoubleClick?: (hit: PreviewPagePoint) => void
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void
  onCopy?: (event: ReactClipboardEvent<HTMLElement>) => void
  onCut?: (event: ReactClipboardEvent<HTMLElement>) => void
  onPaste?: (event: ReactClipboardEvent<HTMLElement>) => void
  onCompositionStart?: (event: ReactCompositionEvent<HTMLElement>) => void
  onCompositionUpdate?: (event: ReactCompositionEvent<HTMLElement>) => void
  onCompositionEnd?: (event: ReactCompositionEvent<HTMLElement>) => void
  onInput?: (event: ReactFormEvent<HTMLTextAreaElement>) => void
  onContextMenu?: () => void
  onActivateDocumentSurface?: () => void
  onOpenSourceLens?: () => void
  contextChromeEnabled?: boolean
  selectionContext?: DocumentContext | null
  functionArgumentEditor?: DocumentFunctionArgumentEditor
  selectionBlockTarget?: DocumentContextChromeTarget | null
  hoverContextTarget?: DocumentContextChromeTarget | null
  linkEditorTarget?: DocumentLinkEditorTarget | null
  onPageHover?: (hit: PreviewPagePoint) => void
  onClearHoverContext?: () => void
  onBlockCommand?: (
    command: SourceCommandKind,
    target?: DocumentContextChromeTarget
  ) => void
  onBlockAction?: (
    action: DocumentBlockContextAction,
    target: DocumentContextChromeTarget
  ) => void
  onCommitLinkEdit?: (
    model: DocumentLinkEditorTarget['inspection']['model']
  ) => Promise<boolean>
  onOpenQuickInsert?: (invocation: QuickInsertInvocation) => void
  selectedVisualStructure?: SelectedVisualStructure | null
  onFormatSelection?: (command: SelectionFormatCommand) => void
  onTextColorSelection?: (color: string) => void
  canShrinkSelection?: boolean
  onExpandSelection?: () => void
  onShrinkSelection?: () => void
  onOpenTableEditor?: () => void
  onOpenMermaidEditor?: () => void
  onAskAgent?: (skillId?: WorkspaceAgentSkillId) => void
  onCopySelection?: () => void
  onCutSelection?: () => void
  onShowSelectionInNodes?: () => void
  onChangeSourceLensDraft?: (value: string) => void
  onCommitSourceLens?: () => void
  onCancelSourceLens?: () => void
  onDismissSourceLens?: () => void
  onRequestSourceLensFinish?: (direction?: DocumentArrowDirection) => void
  onSelectContentPasteFormat?: (format: ContentInputFormat) => void
  onDismissContentPaste?: () => void
  onSelectDocumentCopyChoice?: (choice: DocumentCopyChoice) => void
  onDismissDocumentCopy?: () => void
}
