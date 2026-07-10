import { createHistoryState, createWorkspaceState, type SourceRange } from '@tylina/document-intelligence'
import { describe, expect, test } from 'vitest'

import { createInitialEditorStateFromWorkspace } from '../../../src/renderer/src/editor/state'
import { remapEditorWorkspacePaths } from '../../../src/renderer/src/workspace/path-move'

const rootPath = '/project/paper'
const mainFilePath = `${rootPath}/main.typ`
const introFilePath = `${rootPath}/sections/intro.typ`

describe('workspace path moves', () => {
  test('moves an active workspace without losing source, history, or source ranges', () => {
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
      ...createInitialEditorStateFromWorkspace(workspace),
      activeSourceFilePath: introFilePath,
      selectedSourceRange: range,
      selectionLadderStack: [range],
      documentStructureSelectionReturnTarget: {
        enteredByDirection: 'left' as const,
        originRange: range,
        originKind: 'text-caret' as const
      },
      history: {
        ...createHistoryState(),
        undoStack: [
          {
            kind: 'source-patch' as const,
            patch: { path: introFilePath, before: '= I\n', after: '= Intro\n' },
            viewState: { selectedSourceRange: range }
          }
        ]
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
    expect(moved.history.undoStack[0]?.patch.path).toBe('/project/thesis/sections/intro.typ')
    expect(moved.history.undoStack[0]?.viewState?.selectedSourceRange?.filePath).toBe(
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
})

function createRange(path: string, offset: number): SourceRange {
  return {
    filePath: path,
    start: { path, offset, line: 0, column: offset },
    end: { path, offset, line: 0, column: offset }
  }
}
