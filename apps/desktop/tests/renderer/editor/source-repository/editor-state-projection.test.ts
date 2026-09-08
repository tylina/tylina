import { createWorkspaceState } from '@tylina/document-intelligence'
import { describe, expect, test } from 'vitest'

import {
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  applyDocumentTargetMoveIntent,
  createInitialEditorStateFromWorkspace
} from '../../../../../../packages/editor/src/editor/state'
import {
  projectWorkspaceSourceChange,
  projectWorkspaceSourceSnapshot
} from '../../../../../../packages/editor/src/editor/source-repository/editor-state-projection'
import {
  createStringSourceTextSnapshot,
  type WorkspaceSourceSnapshot
} from '../../../../../../packages/editor/src/editor/source-repository'
import { readWorkspaceMainSource } from '../../../../../../packages/editor/src/editor/workspace-source'

function createSnapshot(revision: number, main = 'Main', chapter = 'Chapter') {
  return {
    id: 'workspace-1', folders: [],
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    revision, sourceRevision: revision,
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
  test('restoring a binary resource adds its path back to the file index', () => {
    const state = createState(), base = createSnapshot(4), path = '/workspace/image.png'
    state.workspace.filePaths = [state.workspace.mainFilePath, '/workspace/unloaded.png']
    const snapshot = { ...base, resources: new Map([[path, { path, kind: 'image' as const, contentsBase64: 'AP+A' }]]) }
    expect(projectWorkspaceSourceSnapshot(state, snapshot).workspace.filePaths).toContain(path)
  })
  test('resource lifecycle removes deleted owned paths while keeping unloaded metadata', () => {
    const state = createState(), snapshot = createSnapshot(4)
    const removed = '/workspace/image.png', retained = '/workspace/unloaded.png'
    state.workspace.resources[removed] = { path: removed, kind: 'image', contentsBase64: 'AA==' }
    state.workspace.filePaths = [state.workspace.mainFilePath, removed, retained]
    const projected = projectWorkspaceSourceSnapshot(state, snapshot)
    expect(projected.workspace.resources[removed]).toBeUndefined()
    expect(projected.workspace.filePaths).not.toContain(removed)
    expect(projected.workspace.filePaths).toContain(retained)
    const redone = projectWorkspaceSourceChange(state, { origin: 'redo', workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision, files: [], fileSetChanged: false, resourcesChanged: true, snapshot })
    expect(redone.workspace.resources[removed]).toBeUndefined()
    expect(redone.workspace.filePaths).not.toContain(removed)
    expect(redone.workspace.filePaths).toContain(retained)
  })

  test('projects added and removed files while retaining unloaded paths in the index', () => {
    const state = createState()
    state.workspace.filePaths = ['/workspace/main.typ', '/workspace/chapter.typ', '/workspace/unloaded.typ']
    const snapshot = createSnapshot(4)
    snapshot.files.delete('/workspace/chapter.typ')
    snapshot.files.set('/workspace/new.typ', { ...snapshot.files.get('/workspace/main.typ')!, path: '/workspace/new.typ' })
    expect(projectWorkspaceSourceSnapshot(state, snapshot).workspace.filePaths).toEqual([
      '/workspace/main.typ', '/workspace/unloaded.typ', '/workspace/new.typ'
    ])
  })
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
      fileSetChanged: false,
      resourcesChanged: false,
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

  test('retains the resource index for a text-only repository transaction', () => {
    const state = {
      ...projectWorkspaceSourceSnapshot(createState(), createSnapshot(1)),
      workspace: {
        ...projectWorkspaceSourceSnapshot(createState(), createSnapshot(1)).workspace,
        resources: {
          '/workspace/images/cover.png': {
            path: '/workspace/images/cover.png',
            kind: 'image' as const
          }
        }
      }
    }
    const snapshot = {
      ...createSnapshot(2, 'Main!', 'Chapter'),
      resources: new Map([
        [
          '/workspace/images/cover.png',
          {
            path: '/workspace/images/cover.png',
            kind: 'image' as const
          }
        ]
      ])
    }

    const projected = projectWorkspaceSourceChange(state, {
      workspaceId: snapshot.id,
      workspaceRevision: 2,
      origin: 'command',
      fileSetChanged: false,
      resourcesChanged: false,
      snapshot,
      files: [{
        filePath: '/workspace/main.typ',
        fileVersion: 2,
        modelVersion: 3,
        changes: [{ rangeOffset: 4, rangeLength: 0, text: '!' }],
        isUndoing: false,
        isRedoing: false,
        resultingSelections: null
      }]
    })

    expect(projected.workspace.resources).toBe(state.workspace.resources)
  })

  test('projects a resource creation without replacing the text file set', () => {
    const state = projectWorkspaceSourceSnapshot(createState(), createSnapshot(1))
    const snapshot = {
      ...createSnapshot(2),
      resources: new Map([
        [
          '/workspace/images/cover.png',
          {
            path: '/workspace/images/cover.png',
            kind: 'image' as const,
            contentsBase64: 'aW1hZ2U='
          }
        ]
      ])
    }

    const projected = projectWorkspaceSourceChange(state, {
      workspaceId: snapshot.id,
      workspaceRevision: 2,
      origin: 'command',
      fileSetChanged: false,
      resourcesChanged: true,
      snapshot,
      files: []
    })

    expect(projected.workspace.resources).not.toBe(state.workspace.resources)
    expect(projected.workspace.resources).toEqual({
      '/workspace/images/cover.png': {
        path: '/workspace/images/cover.png',
        kind: 'image',
        contentsBase64: 'aW1hZ2U='
      }
    })
  })

  test('invalidates transient editing surfaces on every canonical source revision', () => {
    const initial = projectWorkspaceSourceSnapshot(createState(), createSnapshot(1))
    const range = {
      filePath: '/workspace/main.typ',
      start: { path: '/workspace/main.typ', offset: 4, line: 0, column: 4 },
      end: { path: '/workspace/main.typ', offset: 4, line: 0, column: 4 }
    }
    const anchored = applyDocumentTargetMoveIntent(initial, {
      kind: 'placeholder-anchor',
      range
    }) ?? initial
    const snapshot = createSnapshot(2, 'Main!', 'Chapter')

    const projected = projectWorkspaceSourceChange(anchored, {
      workspaceId: snapshot.id,
      workspaceRevision: 2,
      origin: 'undo',
      fileSetChanged: false,
      resourcesChanged: false,
      snapshot,
      files: [{
        filePath: '/workspace/main.typ',
        fileVersion: 2,
        modelVersion: 3,
        changes: [{ rangeOffset: 4, rangeLength: 0, text: '!' }],
        isUndoing: true,
        isRedoing: false,
        resultingSelections: [{ anchor: 4, head: 4 }]
      }]
    })

    expect(anchored.documentAnchor).not.toBeNull()
    expect(projected.documentAnchor).toBeNull()
    expect(projected.documentComposition).toBeNull()
    expect(projected.sourceLensPreview).toBeNull()
  })

  test('compiles source preedit without changing canonical source or history revision', () => {
    const canonical = projectWorkspaceSourceSnapshot(createState(), createSnapshot(1, ''))
    const anchored = applyDocumentTargetMoveIntent(canonical, {
      kind: 'placeholder-anchor',
      range: {
        filePath: '/workspace/main.typ',
        start: { path: '/workspace/main.typ', offset: 0, line: 0, column: 0 },
        end: { path: '/workspace/main.typ', offset: 0, line: 0, column: 0 }
      }
    }) ?? canonical
    const canonicalKey = createEditorCompileRequestKey(anchored)

    const previewed = projectWorkspaceSourceChange(anchored, {
      origin: 'composition-preview',
      workspaceId: 'workspace-1',
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      workspaceRevision: 1, sourceRevision: 1,
      filePath: '/workspace/main.typ',
      startModelVersion: 2,
      currentModelVersion: 3,
      text: createStringSourceTextSnapshot('测试')
    })

    expect(readWorkspaceMainSource(previewed.workspace)).toBe('')
    expect(previewed.workspace.sourceRevision).toBe(1)
    expect(previewed.sourceComposition?.draftSource).toBe('测试')
    expect(previewed.documentAnchor).toBeNull()
    expect(createEditorCompileWorkspace(previewed).files['/workspace/main.typ']?.contents).toBe(
      '测试'
    )
    expect(createEditorCompileRequestKey(previewed)).not.toBe(canonicalKey)

    const cancelled = projectWorkspaceSourceChange(previewed, {
      origin: 'composition-preview',
      workspaceId: 'workspace-1',
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      workspaceRevision: 1, sourceRevision: 1,
      filePath: '/workspace/main.typ',
      startModelVersion: 2,
      currentModelVersion: 4,
      text: createStringSourceTextSnapshot('')
    })

    expect(cancelled.sourceComposition).toBeNull()
    expect(cancelled.documentAnchor).toEqual(anchored.documentAnchor)
    expect(createEditorCompileRequestKey(cancelled)).toBe(canonicalKey)
  })
})
