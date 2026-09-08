import type { RenderedPageMetadata, SourceRange } from '@tylina/document-intelligence'
import type { RenderedPosition } from '@tylina/editor-host/document-intelligence'
import type { RenderedSelectionBox } from './rendered-overlay'
import type { CompileStatus, EditingSurface, EditorState, Mode } from './state'
import type { PreviewKind } from './preview-state'
import {
  readEditorCompileInputVariant,
  type EditorCompileInputVariant
} from './state/compile'

export const TYLINA_RENDERED_EVENT = 'tylina:rendered'
export const TYLINA_RENDERED_SNAPSHOT_REQUEST_EVENT =
  'tylina:request-rendered-snapshot'

export interface TestModeSnapshot {
  activeMode: Mode
  activeEditingSurface: EditingSurface
  compileStatus: CompileStatus
  compileError: string | null
  previewKind: PreviewKind
  compileInputVariant: EditorCompileInputVariant
  renderGeneration: number
  sourceRevision: number
  previewRenderGeneration: number
  previewSourceRevision: number
  selectedSourceRange: SourceRange | null
  selectedRenderedPositions: RenderedPosition[]
  selectedRenderedSelectionBoxes: RenderedSelectionBox[]
  documentTargetKind: 'invisible-source' | 'provider-coarse' | 'placeholder-anchor' | null
  documentTargetAnchorBoxes: RenderedSelectionBox[]
  documentAnchorPageCountRecovery: {
    direction?: 'left' | 'right' | 'up' | 'down'
    skippedRange: SourceRange
    stableRange: SourceRange
  } | null
  documentStructureSelectionReturnTarget: {
    enteredByDirection: 'left' | 'right' | 'up' | 'down'
    originKind: 'text-caret' | 'placeholder-anchor' | 'source-range'
    originRange: SourceRange
  } | null
  mainFilePath: string
  /** Canonical UTF-16 length, excluding preview-only anchors and composition. */
  mainSourceLength: number | null
  pageMetadata: RenderedPageMetadata[]
}

export function createTestModeSnapshot(state: EditorState): TestModeSnapshot {
  return {
    activeMode: state.mode,
    activeEditingSurface: state.activeEditingSurface,
    compileStatus: state.compileStatus,
    compileError: state.compileError,
    previewKind: state.preview.kind,
    compileInputVariant: readEditorCompileInputVariant(state),
    renderGeneration: state.workspace.renderGeneration,
    sourceRevision: state.workspace.sourceRevision,
    previewRenderGeneration: state.preview.snapshot.renderGeneration,
    previewSourceRevision: state.preview.snapshot.sourceRevision,
    selectedSourceRange: state.selectedSourceRange,
    selectedRenderedPositions: state.selectedRenderedPositions.map((position) => ({
      ...position
    })),
    selectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes.map((box) => ({
      ...box
    })),
    documentTargetKind: state.documentInvisibleSourceTarget
      ? 'invisible-source'
      : state.documentProviderCoarseTarget
        ? 'provider-coarse'
        : state.documentAnchor
          ? 'placeholder-anchor'
          : null,
    documentTargetAnchorBoxes: (
      state.documentInvisibleSourceTarget?.anchorBoxes ??
      state.documentProviderCoarseTarget?.anchorBoxes ??
      []
    ).map((box) => ({ ...box })),
    documentAnchorPageCountRecovery: state.documentAnchorPageCountRecovery
      ? {
          direction: state.documentAnchorPageCountRecovery.direction,
          skippedRange: cloneSourceRange(
            state.documentAnchorPageCountRecovery.skippedRange
          ),
          stableRange: cloneSourceRange(
            state.documentAnchorPageCountRecovery.stableRange
          )
        }
      : null,
    documentStructureSelectionReturnTarget:
      state.documentStructureSelectionReturnTarget
        ? {
            enteredByDirection:
              state.documentStructureSelectionReturnTarget.enteredByDirection,
            originKind: state.documentStructureSelectionReturnTarget.originKind,
            originRange: cloneSourceRange(
              state.documentStructureSelectionReturnTarget.originRange
            )
          }
        : null,
    mainFilePath: state.workspace.mainFilePath,
    mainSourceLength: state.workspace.files[state.workspace.mainFilePath]?.contents.length ?? null,
    pageMetadata: state.preview.snapshot.pages.map((page) => ({
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: { ...page.pageOffset }
    }))
  }
}

function cloneSourceRange(range: SourceRange): SourceRange {
  return {
    filePath: range.filePath,
    start: { ...range.start },
    end: { ...range.end }
  }
}

export function createRenderedEventDetail(state: EditorState): TestModeSnapshot {
  return createTestModeSnapshot(state)
}

export function emitRenderedEvent(
  target: { dispatchEvent(event: Event): boolean | void },
  detail: TestModeSnapshot
): boolean | void {
  return target.dispatchEvent(createRenderedEvent(detail))
}

export function subscribeRenderedSnapshotRequests(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener' | 'dispatchEvent'>,
  readDetail: () => TestModeSnapshot
): () => void {
  const emitCurrentSnapshot = (): void => {
    emitRenderedEvent(target, readDetail())
  }
  target.addEventListener(
    TYLINA_RENDERED_SNAPSHOT_REQUEST_EVENT,
    emitCurrentSnapshot
  )
  return () => {
    target.removeEventListener(
      TYLINA_RENDERED_SNAPSHOT_REQUEST_EVENT,
      emitCurrentSnapshot
    )
  }
}

function createRenderedEvent(detail: TestModeSnapshot): CustomEvent<TestModeSnapshot> {
  if (typeof CustomEvent === 'function') {
    return new CustomEvent<TestModeSnapshot>(TYLINA_RENDERED_EVENT, { detail })
  }

  return { type: TYLINA_RENDERED_EVENT, detail } as CustomEvent<TestModeSnapshot>
}
