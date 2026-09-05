import { createWorkspaceState, type SourceRange } from '@tylina/document-intelligence'
import { describe, expect, test } from 'vitest'

import {
  createInitialEditorStateFromWorkspace,
  toggleDocumentFileFocus,
  toggleDocumentFileInvisible
} from '../../../../../packages/editor/src/editor/state'
import { remapEditorWorkspacePaths } from '../../../../../packages/editor/src/workspace/path-move'

const rootPath = '/project/paper'
const mainFilePath = `${rootPath}/main.typ`
const introFilePath = `${rootPath}/sections/intro.typ`

describe('workspace path moves', () => {
  test('moves an active workspace without losing source or source ranges', () => {
    const workspace = createWorkspaceState({
      rootPath,
      mainFilePath,
      files: {
        [mainFilePath]: '= Main\n',
        [introFilePath]: '= Intro\n'
      },
      resources: {
        [`${rootPath}/images/logo.svg`]: {
          path: `${rootPath}/images/logo.svg`,
          kind: 'image',
          contentsBase64: 'PHN2Zy8+'
        }
      }
    })
    const range = createRange(introFilePath, 2)
    const state = {
      ...toggleDocumentFileFocus(
        toggleDocumentFileInvisible(
          createInitialEditorStateFromWorkspace(workspace),
          introFilePath
        ),
        introFilePath
      ),
      activeSourceFilePath: introFilePath,
      selectedSourceRange: range,
      selectionLadderStack: [range],
      documentStructureSelectionReturnTarget: {
        enteredByDirection: 'left' as const,
        originRange: range,
        originKind: 'text-caret' as const
      }
    }

    const moved = remapEditorWorkspacePaths(state, {
      fromPath: rootPath,
      toPath: '/project/thesis'
    })

    expect(moved.workspace.rootPath).toBe('/project/thesis')
    expect(moved.workspace.mainFilePath).toBe('/project/thesis/main.typ')
    expect(moved.workspace.files['/project/thesis/sections/intro.typ']?.contents).toBe(
      '= Intro\n'
    )
    expect(moved.workspace.resources['/project/thesis/images/logo.svg']).toBeTruthy()
    expect(moved.activeSourceFilePath).toBe('/project/thesis/sections/intro.typ')
    expect(moved.selectedSourceRange?.filePath).toBe('/project/thesis/sections/intro.typ')
    expect(moved.documentStructureSelectionReturnTarget?.originRange.filePath).toBe(
      '/project/thesis/sections/intro.typ'
    )
    expect(moved.documentFileNavigationPolicy.focusFilePath).toBe(
      '/project/thesis/sections/intro.typ'
    )
    expect(moved.workspace.sourceRevision).toBe(workspace.sourceRevision + 1)
  })

  test('moves a standalone file without changing its containing workspace root', () => {
    const filePath = '/project/chapter.typ'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath: filePath,
      files: { [filePath]: '= Chapter\n' }
    })
    const state = {
      ...createInitialEditorStateFromWorkspace(workspace),
      activeSourceFilePath: filePath,
      selectedSourceRange: createRange(filePath, 3)
    }

    const moved = remapEditorWorkspacePaths(state, {
      fromPath: filePath,
      toPath: '/project/notes.typ'
    })

    expect(moved.workspace.rootPath).toBe('/project')
    expect(moved.workspace.mainFilePath).toBe('/project/notes.typ')
    expect(moved.workspace.files['/project/chapter.typ']).toBeUndefined()
    expect(moved.workspace.files['/project/notes.typ']?.contents).toBe('= Chapter\n')
    expect(moved.activeSourceFilePath).toBe('/project/notes.typ')
    expect(moved.selectedSourceRange?.filePath).toBe('/project/notes.typ')
  })

  test('remaps the suspended anchor owned by an active Document composition', () => {
    const workspace = createWorkspaceState({
      rootPath,
      mainFilePath,
      files: {
        [mainFilePath]: '= Main\n',
        [introFilePath]: ''
      }
    })
    const range = createRange(introFilePath, 0)
    const state = {
      ...createInitialEditorStateFromWorkspace(workspace),
      selectedSourceRange: range,
      documentComposition: {
        kind: 'document-composition-preview' as const,
        sessionId: 1,
        draftRevision: 1,
        filePath: introFilePath,
        originalSource: '',
        draftSource: '中',
        sourceRange: range,
        selectedSourceRange: createRange(introFilePath, 1),
        originalCompileStatus: 'success' as const,
        originalSelectedRenderedPositions: [],
        originalSelectedRenderedSelectionBoxes: [],
        originalDocumentAnchor: {
          kind: 'document-anchor-preview' as const,
          selectedSourceRange: range,
          anchorSource: '\u00A0'
        },
        originalDocumentInlineMarkupProjection: null
      }
    }

    const moved = remapEditorWorkspacePaths(state, {
      fromPath: rootPath,
      toPath: '/project/thesis'
    })

    expect(moved.documentComposition?.filePath).toBe(
      '/project/thesis/sections/intro.typ'
    )
    expect(moved.documentComposition?.sourceRange.filePath).toBe(
      '/project/thesis/sections/intro.typ'
    )
    expect(moved.documentComposition?.originalDocumentAnchor?.selectedSourceRange.filePath)
      .toBe('/project/thesis/sections/intro.typ')
  })

  test('remaps Windows descendants through canonical path identity', () => {
    const windowsRootPath = 'C:\\Users\\Orange X\\文档'
    const windowsMainFilePath = `${windowsRootPath}\\main.typ`
    const windowsChapterPath = 'c:\\users\\orange x\\文档\\章节\\one.typ'
    const workspace = createWorkspaceState({
      rootPath: windowsRootPath,
      mainFilePath: windowsMainFilePath,
      files: {
        [windowsMainFilePath]: '= Main\n',
        [windowsChapterPath]: '= One\n'
      }
    })

    const moved = remapEditorWorkspacePaths(
      createInitialEditorStateFromWorkspace(workspace),
      {
        fromPath: windowsRootPath,
        toPath: 'D:\\Archive\\论文'
      }
    )

    expect(moved.workspace.rootPath).toBe('D:\\Archive\\论文')
    expect(moved.workspace.mainFilePath).toBe('D:\\Archive\\论文\\main.typ')
    expect(moved.workspace.files['D:\\Archive\\论文\\章节\\one.typ']?.contents).toBe('= One\n')
  })
})

function createRange(path: string, offset: number): SourceRange {
  return {
    filePath: path,
    start: { path, offset, line: 0, column: offset },
    end: { path, offset, line: 0, column: offset }
  }
}
