import { recordSuccessfulRender } from '@tylina/document-intelligence'
import type { RenderedSvgPage } from '../../../../shared/document-intelligence'
import { getRenderedSvgPageOffset } from '../../preview/geometry'
import {
  createRenderedSvgPagesWithReuse,
  type IncrementalSvgRenderStateResult
} from '../preview-state'
import { isCompileOnlyPreviewPatch } from '../pending-source-patch'
import type { EditorState } from '../types'
import { createEditorCompileWorkspace } from './compile'

export function applyRenderedSvgPages(
  state: EditorState,
  svgPages: RenderedSvgPage[]
): EditorState {
  const renderedSvgPages = createRenderedSvgPagesWithReuse(state.preview.svgPages, svgPages)

  if (isCompileOnlyPreviewPatch(state.pendingSourcePatch)) {
    const compileWorkspace = createEditorCompileWorkspace(state)
    const { workspace, snapshot } = recordSuccessfulRender(compileWorkspace, {
      pages: renderedSvgPages.map((page) => ({
        pageIndex: page.pageIndex,
        pageSize: { ...page.pageSize },
        pageOffset: getRenderedSvgPageOffset(page)
      }))
    })

    return {
      ...state,
      workspace: {
        ...state.workspace,
        renderGeneration: workspace.renderGeneration
      },
      compileStatus: 'success',
      compileError: null,
      selectedRenderedPositions: state.selectedRenderedPositions.map((position) => ({
        ...position
      })),
      selectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes.map((box) => ({
        ...box
      })),
      preview: {
        kind: 'typst',
        lines: [],
        svgPages: renderedSvgPages,
        snapshot
      }
    }
  }

  const { workspace, snapshot } = recordSuccessfulRender(state.workspace, {
    pages: renderedSvgPages.map((page) => ({
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: getRenderedSvgPageOffset(page)
    }))
  })

  return {
    ...state,
    workspace,
    compileStatus: 'success',
    compileError: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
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
  result: IncrementalSvgRenderStateResult
): EditorState {
  return applyRenderedSvgPages(
    state,
    result.pages.map((page) => ({
      pageIndex: page.pageIndex,
      pageSize: { ...page.pageSize },
      pageOffset: { ...page.pageOffset },
      svg: ''
    }))
  )
}
