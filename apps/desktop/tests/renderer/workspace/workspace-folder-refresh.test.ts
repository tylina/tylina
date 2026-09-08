import { createWorkspaceState } from '@tylina/document-intelligence'
import { describe, expect, test } from 'vitest'

import { createInitialEditorStateFromWorkspace } from
  '../../../../../packages/editor/src/editor/state'
import { applyWorkspaceFolderRefreshToEditorState } from
  '../../../../../packages/editor/src/workspace/workspace-folder-refresh'

describe('workspace folder refresh', () => {
  test('does not recompile when a watcher confirms the text just saved by Tylina', () => {
    const rootPath = 'C:\\project'
    const projectPath = `${rootPath}\\slides`
    const mainFilePath = `${projectPath}\\main.typ`
    const imagePath = `${rootPath}\\image.png`
    const state = createInitialEditorStateFromWorkspace(createWorkspaceState({
      rootPath,
      mainFilePath,
      rootAccess: 'filesystem',
      diskRevision: 'before', folders: [projectPath],
      filePaths: [mainFilePath, imagePath],
      files: { [mainFilePath]: '= Main\n' },
      resources: {
        [imagePath]: { path: imagePath, kind: 'image' }
      }
    }))
    const record = {
      rootPath,
      mainFilePath,
      rootAccess: 'filesystem' as const,
      diskRevision: 'after',
      activeSourceFilePath: mainFilePath,
      folders: [projectPath],
      filePaths: [mainFilePath, imagePath],
      files: {
        [mainFilePath]: { path: mainFilePath, contents: '= Main\n' }
      },
      resources: {
        [imagePath]: { path: imagePath, kind: 'image' as const }
      }
    }

    expect(applyWorkspaceFolderRefreshToEditorState(state, record, {
      changedPaths: [mainFilePath]
    })).toBe(state)

    expect(applyWorkspaceFolderRefreshToEditorState(state, record, {
      changedPaths: [projectPath, mainFilePath]
    })).toBe(state)

    const directoryOnlyRefresh = applyWorkspaceFolderRefreshToEditorState(state, record, {
      changedPaths: [projectPath]
    })
    expect(directoryOnlyRefresh).not.toBe(state)

    const resourceRefresh = applyWorkspaceFolderRefreshToEditorState(state, record, {
      changedPaths: [rootPath, imagePath]
    })
    expect(resourceRefresh).not.toBe(state)
    expect(resourceRefresh.workspace.diskRevision).toBe('after')
    expect(resourceRefresh.workspace.sourceRevision).toBe(state.workspace.sourceRevision + 1)
  })
})
