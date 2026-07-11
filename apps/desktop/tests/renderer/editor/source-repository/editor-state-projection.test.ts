import { createWorkspaceState } from '@tylina/document-intelligence'
import { describe, expect, test } from 'vitest'

import { createInitialEditorStateFromWorkspace } from '../../../../src/renderer/src/editor/state'
import {
  projectWorkspaceSourceChange,
  projectWorkspaceSourceSnapshot
} from '../../../../src/renderer/src/editor/source-repository/editor-state-projection'
import {
  createStringSourceTextSnapshot,
  type WorkspaceSourceSnapshot
} from '../../../../src/renderer/src/editor/source-repository'
import { readWorkspaceMainSource } from '../../../../src/renderer/src/editor/workspace-source'

function createSnapshot(revision: number, main = 'Main', chapter = 'Chapter') {
  return {
    id: 'workspace-1',
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    revision,
    files: new Map([
      [
        '/workspace/main.typ',
        {
          path: '/workspace/main.typ',
          text: createStringSourceTextSnapshot(main),
          version: revision,
          modelVersion: revision + 1
        }
      ],
      [
        '/workspace/chapter.typ',
        {
          path: '/workspace/chapter.typ',
          text: createStringSourceTextSnapshot(chapter),
          version: revision,
          modelVersion: revision + 1
        }
      ]
    ]),
    resources: new Map()
  } satisfies WorkspaceSourceSnapshot
}

function createState() {
  return createInitialEditorStateFromWorkspace(
    createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': 'Old main',
        '/workspace/chapter.typ': 'Old chapter'
      }
    })
  )
}

describe('editor state source projection', () => {
  test('creates a complete read-only view from a repository workspace snapshot', () => {
    const projected = projectWorkspaceSourceSnapshot(createState(), createSnapshot(4))

    expect(readWorkspaceMainSource(projected.workspace)).toBe('Main')
    expect(projected.workspace.sourceRevision).toBe(4)
    expect(projected.workspace.files).toEqual({
      '/workspace/main.typ': { path: '/workspace/main.typ', contents: 'Main' },
      '/workspace/chapter.typ': {
        path: '/workspace/chapter.typ',
        contents: 'Chapter'
      }
    })
  })

  test('updates only files named by a repository transaction', () => {
    const state = projectWorkspaceSourceSnapshot(createState(), createSnapshot(1))
    const snapshot = createSnapshot(2, 'Main!', 'Chapter')
    const projected = projectWorkspaceSourceChange(state, {
      workspaceId: snapshot.id,
      workspaceRevision: 2,
      origin: 'command',
      snapshot,
      files: [
        {
          filePath: '/workspace/main.typ',
          fileVersion: 2,
          modelVersion: 3,
          changes: [{ rangeOffset: 4, rangeLength: 0, text: '!' }],
          isUndoing: false,
          isRedoing: false,
          resultingSelections: null
        }
      ]
    })

    expect(readWorkspaceMainSource(projected.workspace)).toBe('Main!')
    expect(projected.workspace.files['/workspace/chapter.typ']).toBe(
      state.workspace.files['/workspace/chapter.typ']
    )
  })
})
