// @vitest-environment happy-dom

import { createWorkspaceState } from '@tylina/document-intelligence'
import { afterEach, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { EditorSourceRuntime } from '../../../../src/renderer/src/editor/source-repository/editor-source-runtime'
import { getTylinaMonacoWorkspaceEditBridge } from '../../../../src/renderer/src/editor/source-repository/monaco-workspace-edit-bridge'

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
          filePath: snapshot.mainFilePath,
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
})
