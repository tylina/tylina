import {
  recordSuccessfulRender,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type { RenderedSvgPage } from '../../../../shared/document-intelligence'
import { getRenderedSvgPageOffset } from '../../preview/geometry'
import {
  createRenderedSvgPagesWithReuse,
  type IncrementalSvgRenderStateResult
} from '../preview-state'
import { hasCompileOnlyPreview } from '../transient-previews'
import type { EditorState } from '../types'
import { createEditorCompileWorkspace } from './compile'

export function applyRenderedSvgPages(
  state: EditorState,
  svgPages: RenderedSvgPage[]
): EditorState {
  const renderedSvgPages = createRenderedSvgPagesWithReuse(state.preview.svgPages, svgPages)
  const compileOnlyPreview = hasCompileOnlyPreview(state)
  const artifactWorkspace = compileOnlyPreview
    ? createEditorCompileWorkspace(state)
    : state.workspace

  return applyRenderedSvgArtifact(state, renderedSvgPages, {
    artifactWorkspace,
    currentInput: true,
    preserveRenderedFeedback: compileOnlyPreview
  })
}

function applyRenderedSvgArtifact(
  state: EditorState,
  renderedSvgPages: RenderedSvgPage[],
  {
    artifactWorkspace,
    currentInput,
    preserveRenderedFeedback
  }: {
    artifactWorkspace: WorkspaceState
    currentInput: boolean
    preserveRenderedFeedback: boolean
  }
): EditorState {
  const { workspace, snapshot } = recordSuccessfulRender(
    {
      ...artifactWorkspace,
      renderGeneration: state.workspace.renderGeneration
    },
    {
      pages: renderedSvgPages.map((page) => ({
        pageIndex: page.pageIndex,
        pageSize: { ...page.pageSize },
        pageOffset: getRenderedSvgPageOffset(page)
      }))
    }
  )

  return {
    ...state,
    workspace: {
      ...state.workspace,
      renderGeneration: workspace.renderGeneration
    },
    compileStatus: currentInput
      ? 'success'
      : state.compileStatus === 'first-render-pending'
        ? 'compiling'
        : state.compileStatus === 'first-render-failed'
          ? 'failed'
          : state.compileStatus,
    compileError: currentInput ? null : state.compileError,
    selectedRenderedPositions: preserveRenderedFeedback
      ? state.selectedRenderedPositions.map((position) => ({ ...position }))
      : [],
    selectedRenderedSelectionBoxes: preserveRenderedFeedback
      ? state.selectedRenderedSelectionBoxes.map((box) => ({ ...box }))
      : [],
    preview: {
      kind: 'typst',
      lines: [],
      svgPages: renderedSvgPages,
      snapshot
    }
  }
}

export function applyIncrementalSvgRenderResult(
  state: EditorState,
  result: IncrementalSvgRenderStateResult,
  options: {
    artifactWorkspace?: WorkspaceState
    currentInput?: boolean
  } = {}
): EditorState {
  const renderedSvgPages = createRenderedSvgPagesWithReuse(
    state.preview.svgPages,
    result.pages.map((page) => ({
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: { ...page.pageOffset },
      svg: ''
    }))
  )
  const currentInput = options.currentInput ?? true
  const compileOnlyPreview = currentInput && hasCompileOnlyPreview(state)

  return applyRenderedSvgArtifact(state, renderedSvgPages, {
    artifactWorkspace:
      options.artifactWorkspace ??
      (compileOnlyPreview ? createEditorCompileWorkspace(state) : state.workspace),
    currentInput,
    preserveRenderedFeedback: compileOnlyPreview
  })
}
