import { describe, expect, test, vi } from 'vitest'

import type {
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi
} from '@tylina/editor-host/workspace-persistence'
import { createWorkspaceState } from '@tylina/document-intelligence'
import {
  createInitialEditorState,
  createInitialEditorStateFromWorkspace
} from '../../../../../packages/editor/src/editor/state'
import { openWorkspaceSourceFile } from '../../../../../packages/editor/src/workspace/workspace-source-file-opening'

describe('workspace source file opening', () => {
  test('a rejected mainless file admission does not advance the disk baseline', async () => {
    const rootPath = '/workspace', filePath = '/workspace/notes.txt'
    const record: PersistedWorkspaceRecord = { rootPath, mainFilePath: null, activeSourceFilePath: null,
      files: {}, resources: {}, filePaths: [filePath] }
    const diskWorkspaceRef = { current: record }
    const setBrowsingWorkspace = vi.fn(() => { throw new Error('Composition prevents admission') })
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(await openWorkspaceSourceFile({ filePath,
        workspacePersistence: { readWorkspaceTextFile: async () => ({ path: filePath, contents: 'Notes' }) } as unknown as WorkspacePersistenceApi,
        browsingWorkspaceRef: { current: record }, setBrowsingWorkspace, editorStateRef: { current: createInitialEditorState() },
        setEditorState: vi.fn(), replaceEditorState: vi.fn(), diskWorkspaceRef, requestGenerationRef: { current: 0 }
      })).toBe(false)
      expect(setBrowsingWorkspace).toHaveBeenCalledWith(expect.objectContaining({ activeSourceFilePath: filePath }), { history: 'admission' })
      expect(diskWorkspaceRef.current).toBe(record)
    } finally { error.mockRestore() }
  })
  test('a cancelled main-file read does not change the editor or its disk baseline', async () => {
    const rootPath = '/workspace', filePath = '/workspace/slides.typ'
    const state = createInitialEditorStateFromWorkspace(createWorkspaceState({ rootPath,
      mainFilePath: '/workspace/main.typ', files: { '/workspace/main.typ': '= Main' } }))
    const abort = new AbortController(), replaceEditorState = vi.fn()
    const baseline: PersistedWorkspaceRecord = { rootPath, mainFilePath: state.workspace.mainFilePath,
      activeSourceFilePath: state.activeSourceFilePath, files: state.workspace.files, resources: {} }
    const diskWorkspaceRef = { current: baseline }
    const readWorkspaceTextFile = vi.fn(async () => {
      abort.abort(new Error('Cancelled'))
      return { path: filePath, contents: '= Slides' }
    })
    await expect(openWorkspaceSourceFile({ filePath, editorFileTarget: 'main', signal: abort.signal,
      workspacePersistence: { readWorkspaceTextFile } as unknown as WorkspacePersistenceApi,
      browsingWorkspaceRef: { current: null }, setBrowsingWorkspace: vi.fn(), editorStateRef: { current: state },
      setEditorState: vi.fn(), replaceEditorState, diskWorkspaceRef, requestGenerationRef: { current: 0 },
    })).resolves.toBe(false)
    expect(replaceEditorState).not.toHaveBeenCalled()
    expect(diskWorkspaceRef.current).toBe(baseline)
  })
  test('a rejected admission leaves the disk comparison baseline untouched', async () => {
    const rootPath = '/workspace', filePath = '/workspace/chapter.typ'
    const state = createInitialEditorStateFromWorkspace(createWorkspaceState({ rootPath,
      mainFilePath: '/workspace/main.typ', files: { '/workspace/main.typ': '= Main' } }))
    const baseline: PersistedWorkspaceRecord = { rootPath, mainFilePath: state.workspace.mainFilePath,
      activeSourceFilePath: state.activeSourceFilePath, files: state.workspace.files, resources: {} }
    const diskWorkspaceRef = { current: baseline }
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      await expect(openWorkspaceSourceFile({ filePath,
        workspacePersistence: { readWorkspaceTextFile: async () => ({ path: filePath, contents: 'Late disk bytes' }) } as unknown as WorkspacePersistenceApi,
        browsingWorkspaceRef: { current: null }, setBrowsingWorkspace: vi.fn(), editorStateRef: { current: state },
        setEditorState: vi.fn(), replaceEditorState: () => { throw new Error('An active composition prevents admission') },
        diskWorkspaceRef, requestGenerationRef: { current: 0 },
      })).resolves.toBe(false)
      expect(diskWorkspaceRef.current).toBe(baseline)
      expect(state.workspace.files[filePath]).toBeUndefined()
    } finally { error.mockRestore() }
  })

  test('materializes an unloaded browsing file before handing it to main-file selection', async () => {
    const rootPath = '/workspace'
    const filePath = `${rootPath}/slides.typ`
    const browsingWorkspace: PersistedWorkspaceRecord = {
      rootPath,
      mainFilePath: null,
      rootAccess: 'filesystem',
      activeSourceFilePath: null,
      filePaths: [filePath],
      files: {},
      resources: {}
    }
    const baseline: PersistedWorkspaceRecord = {
      ...browsingWorkspace,
      files: {}
    }
    const readWorkspaceTextFile = vi.fn().mockResolvedValue({
      path: filePath,
      contents: '= Slides\n'
    })
    const onBrowsingWorkspaceFileOpened = vi.fn()
    const setBrowsingWorkspace = vi.fn()
    const editorState = createInitialEditorState()

    await expect(openWorkspaceSourceFile({
      filePath,
      workspacePersistence: {
        readWorkspaceTextFile
      } as unknown as WorkspacePersistenceApi,
      browsingWorkspaceRef: { current: browsingWorkspace },
      setBrowsingWorkspace,
      editorStateRef: { current: editorState },
      setEditorState: vi.fn(),
      replaceEditorState: vi.fn(),
      diskWorkspaceRef: { current: baseline },
      requestGenerationRef: { current: 0 },
      onBrowsingWorkspaceFileOpened
    })).resolves.toBe(true)

    expect(onBrowsingWorkspaceFileOpened).toHaveBeenCalledOnce()
    expect(readWorkspaceTextFile).toHaveBeenCalledWith({ rootPath, path: filePath })
    expect(onBrowsingWorkspaceFileOpened).toHaveBeenCalledWith(
      expect.objectContaining({
        activeSourceFilePath: filePath,
        files: {
          [filePath]: { path: filePath, contents: '= Slides\n' }
        }
      })
    )
    expect(setBrowsingWorkspace).not.toHaveBeenCalled()
  })

  test('materializes an unloaded editor file before switching the workspace main file', async () => {
    const rootPath = '/workspace'
    const mainFilePath = `${rootPath}/main.typ`
    const filePath = `${rootPath}/slides.typ`
    const editorState = createInitialEditorStateFromWorkspace(createWorkspaceState({
      rootPath,
      mainFilePath,
      filePaths: [mainFilePath, filePath],
      files: { [mainFilePath]: '= Main\n' }
    }))
    const readWorkspaceTextFile = vi.fn().mockResolvedValue({
      path: filePath,
      contents: '= Slides\n'
    })
    const replaceEditorState = vi.fn()

    await expect(openWorkspaceSourceFile({
      filePath,
      editorFileTarget: 'main',
      workspacePersistence: {
        readWorkspaceTextFile
      } as unknown as WorkspacePersistenceApi,
      browsingWorkspaceRef: { current: null },
      setBrowsingWorkspace: vi.fn(),
      editorStateRef: { current: editorState },
      setEditorState: vi.fn(),
      replaceEditorState,
      diskWorkspaceRef: { current: null },
      requestGenerationRef: { current: 0 }
    })).resolves.toBe(true)

    expect(replaceEditorState).toHaveBeenCalledOnce()
    expect(replaceEditorState).toHaveBeenCalledWith(expect.objectContaining({
      activeSourceFilePath: filePath,
      workspace: expect.objectContaining({
        mainFilePath: filePath,
        files: expect.objectContaining({
          [filePath]: { path: filePath, contents: '= Slides\n' }
        })
      })
    }), { history: 'admission' })
  })

  test('reports a blocked main-file switch instead of claiming success', async () => {
    const rootPath = '/workspace'
    const mainFilePath = `${rootPath}/main.typ`
    const filePath = `${rootPath}/slides.typ`
    const editorState = {
      ...createInitialEditorStateFromWorkspace(createWorkspaceState({
        rootPath,
        mainFilePath,
        files: {
          [mainFilePath]: '= Main\n',
          [filePath]: '= Slides\n'
        }
      })),
      sourceComposition: {
        kind: 'source-composition-preview' as const,
        filePath: mainFilePath,
        startModelVersion: 1,
        currentModelVersion: 2,
        draftSource: '= Main候选\n',
        originalDocumentAnchor: null
      }
    }
    const replaceEditorState = vi.fn()

    await expect(openWorkspaceSourceFile({
      filePath,
      editorFileTarget: 'main',
      workspacePersistence: undefined,
      browsingWorkspaceRef: { current: null },
      setBrowsingWorkspace: vi.fn(),
      editorStateRef: { current: editorState },
      setEditorState: vi.fn(),
      replaceEditorState,
      diskWorkspaceRef: { current: null },
      requestGenerationRef: { current: 0 }
    })).resolves.toBe(false)

    expect(replaceEditorState).not.toHaveBeenCalled()
  })
})
