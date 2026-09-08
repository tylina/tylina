// @vitest-environment happy-dom
import { requireMainFile } from '../../helpers/main-file'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { afterEach, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { EditorSourceRuntime } from '../../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { getTylinaMonacoWorkspaceEditBridge } from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import {
  createInitialLoadingEditorState,
  createSourcePaneState
} from '../../../../../../packages/editor/src/editor/state'
import { bindSourceEditorDocumentToModel } from '../../../../../../packages/editor/src/source-editor/model'
import { isSameMonacoSourceEditorUri } from '../../../../../../packages/editor/src/source-editor/uri'
import { createWorkspaceMainFileOpenResult } from '../../../../../../packages/editor/src/workspace/open-result'
import { applyPersistedWorkspaceOpenResultToState } from '../../../../../../packages/editor/src/workspace/persistence-model'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'

const runtimes: EditorSourceRuntime[] = []

afterEach(() => {
  for (const runtime of runtimes.splice(0)) {
    runtime.dispose()
  }
  for (const model of monaco.editor.getModels()) {
    model.dispose()
  }
})

function createWorkspace(rootPath: string, source: string) {
  return createWorkspaceState({
    rootPath,
    mainFilePath: `${rootPath}/main.typ`,
    files: { [`${rootPath}/main.typ`]: source }
  })
}

describe('EditorSourceRuntime', () => {
  test('upgrades canonical models to Typst without replacing them', () => {
    const runtime = new EditorSourceRuntime({
      workspace: createWorkspace('/workspace', '#let answer = 42')
    })
    runtimes.push(runtime)
    const model = runtime.repository.getModel('/workspace/main.typ')

    expect(model.getLanguageId()).toBe('plaintext')
    if (!monaco.languages.getLanguages().some(({ id }) => id === 'typst')) {
      monaco.languages.register({ id: 'typst' })
    }
    runtime.setLanguageId('typst')

    expect(runtime.repository.getModel('/workspace/main.typ')).toBe(model)
    expect(model.getLanguageId()).toBe('typst')
  })

  test('owns one repository until an explicit workspace open replaces it', () => {
    const onChange = vi.fn()
    const runtime = new EditorSourceRuntime({
      workspace: createWorkspace('/first', 'First'),
      onChange
    })
    runtimes.push(runtime)
    const first = runtime.repository
    const firstModel = first.getModel('/first/main.typ')

    const second = runtime.openWorkspace(createWorkspace('/second', 'Second'))

    expect(second).not.toBe(first)
    expect(firstModel.isDisposed()).toBe(true)
    expect(second.getSnapshot().files.get('/second/main.typ')?.text.getText()).toBe('Second')
  })

  test('forwards repository transactions synchronously to one projection callback', () => {
    const onChange = vi.fn()
    const runtime = new EditorSourceRuntime({
      workspace: createWorkspace('/workspace', 'Main'),
      onChange
    })
    runtimes.push(runtime)
    const snapshot = runtime.repository.getSnapshot()

    runtime.repository.applyWorkspaceTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      label: 'Insert',
      code: 'test',
      files: [
        {
          filePath: requireMainFile(snapshot),
          fileVersion: 0,
          edits: [{ start: 4, end: 4, insert: '!' }]
        }
      ]
    })

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0]?.[0]).toMatchObject({
      workspaceRevision: 1,
      files: [{ filePath: '/workspace/main.typ', fileVersion: 1 }]
    })
  })

  test('forwards source composition previews before the one canonical commit', () => {
    const onChange = vi.fn()
    const runtime = new EditorSourceRuntime({
      workspace: createWorkspace('/workspace', ''),
      onChange
    })
    runtimes.push(runtime)
    const filePath = '/workspace/main.typ'
    const model = runtime.repository.getModel(filePath)

    runtime.repository.beginComposition(filePath)
    model.pushEditOperations(
      null,
      [{ range: new monaco.Range(1, 1, 1, 1), text: '测试' }],
      () => null
    )

    expect(runtime.repository.getSnapshot().revision).toBe(0)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0]?.[0]).toMatchObject({
      origin: 'composition-preview',
      workspaceRevision: 0,
      filePath,
      text: expect.objectContaining({ getText: expect.any(Function) })
    })
    expect(onChange.mock.calls[0]?.[0].text.getText()).toBe('测试')

    runtime.repository.endComposition(filePath)

    expect(runtime.repository.getSnapshot().revision).toBe(1)
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange.mock.calls[1]?.[0]).toMatchObject({
      origin: 'composition',
      workspaceRevision: 1
    })
  })

  test('applies Tinymist Draft edits whose untitled URI omits the path slash', async () => {
    const rootPath = '/drafts/20260713-rename'
    const filePath = `${rootPath}/main.typ`
    const runtime = new EditorSourceRuntime({
      workspace: createWorkspace(rootPath, '#let x = 1')
    })
    runtimes.push(runtime)

    await getTylinaMonacoWorkspaceEditBridge().apply({
      edits: [{
        resource: {
          toString: () => 'untitled:drafts/20260713-rename/main.typ'
        },
        textEdit: {
          range: {
            startLineNumber: 1,
            startColumn: 6,
            endLineNumber: 1,
            endColumn: 7
          },
          text: 'answer'
        }
      }]
    })

    expect(runtime.repository.getModel(filePath).getValue()).toBe('#let answer = 1')
  })

  test('keeps the repository and stable models for a same-root baseline refresh', () => {
    const runtime = new EditorSourceRuntime({
      workspace: createWorkspace('/workspace', 'Main'),
      onChange: vi.fn()
    })
    runtimes.push(runtime)
    const repository = runtime.repository
    const model = repository.getModel('/workspace/main.typ')
    const refreshed = createWorkspace('/workspace', 'Main')
    refreshed.resources['/workspace/image.svg'] = {
      path: '/workspace/image.svg',
      kind: 'image',
      contentsBase64: 'PHN2Zy8+'
    }

    expect(runtime.syncWorkspace(refreshed)).toBe(repository)
    expect(runtime.repository.getModel('/workspace/main.typ')).toBe(model)
    expect(model.isDisposed()).toBe(false)
  })

  test.each([
    {
      name: 'Windows drive path',
      rootPath: 'C:\\Projects\\OrangeX4-Resume',
      mainFilePath: 'C:\\Projects\\OrangeX4-Resume\\resume.typ'
    },
    {
      name: 'Windows drive path with spaces and CJK',
      rootPath: 'D:\\文档 工作区\\示例',
      mainFilePath: 'D:\\文档 工作区\\示例\\主 文件.typ'
    },
    {
      name: 'Windows UNC path',
      rootPath: '\\\\BUILD-SERVER\\团队 共享',
      mainFilePath: '\\\\BUILD-SERVER\\团队 共享\\main.typ'
    },
    {
      name: 'POSIX path',
      rootPath: '/home/example/文档 workspace',
      mainFilePath: '/home/example/文档 workspace/main.typ'
    }
  ])('binds a real Monaco model after choosing the first main file for a $name', ({
    rootPath,
    mainFilePath
  }) => {
    const initialState = createInitialLoadingEditorState('')
    const runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
    runtimes.push(runtime)
    const browsingWorkspace: PersistedWorkspaceRecord = {
      rootPath,
      rootAccess: 'filesystem',
      mainFilePath: null,
      activeSourceFilePath: null,
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: '= Resume\n'
        }
      },
      resources: {}
    }
    const result = createWorkspaceMainFileOpenResult({
      workspace: browsingWorkspace,
      filePath: mainFilePath,
      now: 1
    })
    const applied = applyPersistedWorkspaceOpenResultToState({
      result,
      currentState: initialState,
      recentEntries: [],
      sidebarCollapsed: false,
      hasDocumentIntelligence: true
    })
    const repository = runtime.syncWorkspace(applied.state.workspace)
    const pane = createSourcePaneState(applied.state)
    const model = repository.getModel(pane.filePath)

    expect(isSameMonacoSourceEditorUri(model.uri.toString(), pane.document.uri)).toBe(true)
    expect(() => bindSourceEditorDocumentToModel(pane.document, model)).not.toThrow()
  })
})
