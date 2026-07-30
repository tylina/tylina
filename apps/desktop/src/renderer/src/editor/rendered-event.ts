import type { RenderedPageMetadata, SourceRange } from '@tylina/document-intelligence'
import type { RenderedPosition } from '../../../shared/document-intelligence'
import type { RenderedSelectionBox } from './rendered-overlay'
import type { CompileStatus, EditingSurface, EditorState, Mode } from './state'
import type { PreviewKind } from './preview-state'
import {
  readEditorCompileInputVariant,
  type EditorCompileInputVariant
} from './state/compile'

export const TYLINA_RENDERED_EVENT = 'tylina:rendered'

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
  mainFilePath: string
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
    mainFilePath: state.workspace.mainFilePath,
    pageMetadata: state.preview.snapshot.pages.map((page) => ({
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: { ...page.pageOffset }
    }))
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

function createRenderedEvent(detail: TestModeSnapshot): CustomEvent<TestModeSnapshot> {
  if (typeof CustomEvent === 'function') {
    return new CustomEvent<TestModeSnapshot>(TYLINA_RENDERED_EVENT, { detail })
  }

  return { type: TYLINA_RENDERED_EVENT, detail } as CustomEvent<TestModeSnapshot>
}
