import {
  createWorkspaceState,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type { EditorState } from './state'
import type { DocumentInteractionScope } from './types'
import { createLoadingPreview, createScaffoldPreview } from './preview-state'
import { createCollapsedSourceRange } from './source-text'
import { createDefaultDocumentFileNavigationPolicy } from './state/document-file-navigation'
import { applyDocumentPlaceholderAnchorRange } from './state/document-targets'

export const DEFAULT_MAIN_FILE_PATH = '/untitled/main.typ'

export const initialSource = `= Tylina

English Typst preview sample.

中文预览样例，用来验证中英文混排。

== 列表

- 无序列表项
- Nested marker target
  - 子列表项

+ 有序列表项
+ Numbered target

== 结构对象

#rect(fill: blue)[test]

== 数学

Inline math $x + y$ continues with 中文 text.

$ x^2 + y^2 = z^2 $

== Figure and table

#figure(
  rect(width: 80pt, height: 28pt, fill: rgb("#dbeafe"))[Figure text],
  caption: [中英文 figure caption],
) <fig:rect>

#figure(
  table(
    columns: 3,
    [项目], [English], [数值],
    [A], [sample], [1],
    [B], [中文], [2],
  ),
  caption: [中英文 table caption],
) <tbl:demo>
`

export function createInitialEditorState(source = initialSource): EditorState {
  const workspace = createWorkspaceState({
    rootPath: '/untitled',
    mainFilePath: DEFAULT_MAIN_FILE_PATH,
    files: {
      [DEFAULT_MAIN_FILE_PATH]: source
    }
  })

  const rendered = createScaffoldPreview(workspace)

  return {
    mode: 'document',
    activeEditingSurface: 'document',
    documentInteractionScope: 'entry',
    documentFileNavigationPolicy: createDefaultDocumentFileNavigationPolicy(),
    activeSourceFilePath: workspace.mainFilePath,
    workspace: rendered.workspace,
    sourceLensPreview: null,
    preamblePreview: null,
    sourceComposition: null,
    documentNodeDragPreview: null,
    documentComposition: null,
    documentInlineMarkupProjection: null,
    documentAnchor: null,
    documentAnchorPageCountRecovery: null,
    externalEditTransition: null,
    compileStatus: 'scaffold',
    compileError: null,
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: rendered.preview
  }
}

export function createInitialEditorStateFromWorkspace(
  workspace: WorkspaceState,
  documentInteractionScope: DocumentInteractionScope = 'workspace'
): EditorState {
  const runtimeWorkspace = createRuntimeInitialWorkspace(workspace)
  const rendered = createScaffoldPreview(runtimeWorkspace)

  return {
    mode: 'document',
    activeEditingSurface: 'document',
    documentInteractionScope,
    documentFileNavigationPolicy: createDefaultDocumentFileNavigationPolicy(),
    activeSourceFilePath: runtimeWorkspace.mainFilePath,
    workspace: rendered.workspace,
    sourceLensPreview: null,
    preamblePreview: null,
    sourceComposition: null,
    documentNodeDragPreview: null,
    documentComposition: null,
    documentInlineMarkupProjection: null,
    documentAnchor: null,
    documentAnchorPageCountRecovery: null,
    externalEditTransition: null,
    compileStatus: 'scaffold',
    compileError: null,
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: rendered.preview
  }
}

export function createInitialLoadingEditorState(source = initialSource): EditorState {
  const workspace = createWorkspaceState({
    rootPath: '/untitled',
    mainFilePath: DEFAULT_MAIN_FILE_PATH,
    files: {
      [DEFAULT_MAIN_FILE_PATH]: source
    }
  })

  return applyInitialEmptyDocumentAnchor({
    mode: 'document',
    activeEditingSurface: 'document',
    documentInteractionScope: 'entry',
    documentFileNavigationPolicy: createDefaultDocumentFileNavigationPolicy(),
    activeSourceFilePath: workspace.mainFilePath,
    workspace,
    sourceLensPreview: null,
    preamblePreview: null,
    sourceComposition: null,
    documentNodeDragPreview: null,
    documentComposition: null,
    documentInlineMarkupProjection: null,
    documentAnchor: null,
    documentAnchorPageCountRecovery: null,
    externalEditTransition: null,
    compileStatus: 'first-render-pending',
    compileError: null,
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: createLoadingPreview(workspace)
  })
}

export function createInitialLoadingEditorStateFromWorkspace(
  workspace: WorkspaceState,
  documentInteractionScope: DocumentInteractionScope = 'workspace'
): EditorState {
  const runtimeWorkspace = createRuntimeInitialWorkspace(workspace)

  return applyInitialEmptyDocumentAnchor({
    mode: 'document',
    activeEditingSurface: 'document',
    documentInteractionScope,
    documentFileNavigationPolicy: createDefaultDocumentFileNavigationPolicy(),
    activeSourceFilePath: runtimeWorkspace.mainFilePath,
    workspace: runtimeWorkspace,
    sourceLensPreview: null,
    preamblePreview: null,
    sourceComposition: null,
    documentNodeDragPreview: null,
    documentComposition: null,
    documentInlineMarkupProjection: null,
    documentAnchor: null,
    documentAnchorPageCountRecovery: null,
    externalEditTransition: null,
    compileStatus: 'first-render-pending',
    compileError: null,
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: createLoadingPreview(runtimeWorkspace)
  })
}

function applyInitialEmptyDocumentAnchor(state: EditorState): EditorState {
  const mainFilePath = state.workspace.mainFilePath
  const source = state.workspace.files[mainFilePath]?.contents
  if (source !== '') {
    return state
  }

  return applyDocumentPlaceholderAnchorRange(
    state,
    createCollapsedSourceRange({ source, mainFilePath, offset: 0 })
  )
}

function createRuntimeInitialWorkspace(workspace: WorkspaceState): WorkspaceState {
  return {
    ...workspace,
    files: Object.fromEntries(
      Object.entries(workspace.files).map(([path, file]) => [
        path,
        { path: file.path, contents: file.contents }
      ])
    ),
    resources: Object.fromEntries(
      Object.entries(workspace.resources).map(([path, resource]) => [
        path,
        { ...resource }
      ])
    ),
    sourceRevision: 0,
    renderGeneration: 0
  }
}
