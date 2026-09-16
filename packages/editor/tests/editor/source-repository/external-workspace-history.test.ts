// @vitest-environment happy-dom
import { createWorkspaceState } from '@tylina/document-intelligence'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { afterEach, describe, expect, it } from 'vitest'
import { EditorSourceRuntime } from '../../../src/editor/source-repository/editor-source-runtime'

const runtimes: EditorSourceRuntime[] = []
afterEach(() => runtimes.splice(0).forEach((runtime) => runtime.dispose()))
function setup() {
  const root = `/external-history-${crypto.randomUUID()}`
  const main = `${root}/main.typ`, image = `${root}/data.bin`
  const workspace = createWorkspaceState({ rootPath: root, mainFilePath: main, files: { [main]: 'Original.' },
    resources: { [image]: { path: image, kind: 'data', contentsBase64: 'AQI=' } } })
  const runtime = new EditorSourceRuntime({ workspace })
  runtimes.push(runtime)
  const model = runtime.repository.getModel(main)
  model.pushEditOperations(null, [{ range: new monaco.Range(1, 10, 1, 10), text: ' Typed.' }], () => null)
  const text = () => runtime.repository.getSnapshot().files.get(main)?.text.getText()
  return { runtime, workspace, main, image, model, text }
}

describe('external workspace updates on the shared Monaco history', () => {
  it('keeps earlier native input and atomically restores text, EOL, BOM and resources', async () => {
    const { runtime, workspace, main, image, model, text } = setup()
    const external = '\ufeffExternal.\r\nSecond line.\r\n'
    runtime.syncWorkspace({ ...workspace,
      files: { [main]: { path: main, contents: external } },
      resources: { [image]: { path: image, kind: 'data', contentsBase64: 'AwQ=' } }
    }, { history: 'external' })
    expect(runtime.repository.getModel(main)).toBe(model)
    expect(text()).toBe(external)
    const contentEvents: monaco.editor.IModelContentChangedEvent[] = []
    const listener = model.onDidChangeContent((event) => contentEvents.push(event))
    expect((await runtime.repository.undo(main)).status).toBe('applied')
    listener.dispose()
    // Monaco views consume each content event as edits against one snapshot.
    // Combining a text replacement with an EOL replacement in that event is invalid.
    for (const event of contentEvents) {
      const changes = [...event.changes].sort((left, right) => left.rangeOffset - right.rangeOffset)
      for (let index = 1; index < changes.length; index++) {
        expect(changes[index].rangeOffset).toBeGreaterThanOrEqual(changes[index - 1].rangeOffset + changes[index - 1].rangeLength)
      }
    }
    expect(text()).toBe('Original. Typed.')
    expect(runtime.repository.getSnapshot().resources.get(image)?.contentsBase64).toBe('AQI=')
    expect((await runtime.repository.undo(main)).status).toBe('applied')
    expect(text()).toBe('Original.')
    await runtime.repository.redo(main)
    await runtime.repository.redo(main)
    expect(text()).toBe(external)
    expect(runtime.repository.getSnapshot().resources.get(image)?.contentsBase64).toBe('AwQ=')
  })

  it('treats an external binary-only update as one undo action without replacing the source model', async () => {
    const { runtime, workspace, main, image, model, text } = setup()
    runtime.syncWorkspace({ ...workspace, files: { [main]: { path: main, contents: text()! } }, resources: {} }, { history: 'external' })
    expect(runtime.repository.getSnapshot().resources.has(image)).toBe(false)
    await runtime.repository.undo(main)
    expect(text()).toBe('Original. Typed.')
    expect(runtime.repository.getSnapshot().resources.get(image)?.contentsBase64).toBe('AQI=')
    await runtime.repository.undo(main)
    expect(text()).toBe('Original.')
    expect(runtime.repository.getModel(main)).toBe(model)
  })

  it('restores file creation, deletion and text/binary transitions with one transaction', async () => {
    const { runtime, workspace, main, image, text } = setup()
    const nextMain = `${workspace.rootPath}/chapter.typ`
    runtime.syncWorkspace({ ...workspace, mainFilePath: nextMain,
      files: { [nextMain]: { path: nextMain, contents: 'New main.' }, [image]: { path: image, contents: 'Now text.' } },
      resources: { [main]: { path: main, kind: 'other', contentsBase64: 'AP8=' } }
    }, { history: 'external' })
    expect(runtime.repository.getSnapshot().files.has(main)).toBe(false)
    expect(runtime.repository.getSnapshot().resources.has(image)).toBe(false)
    expect((await runtime.repository.undo(nextMain)).status).toBe('applied')
    expect(text()).toBe('Original. Typed.')
    expect(runtime.repository.getSnapshot().mainFilePath).toBe(main)
    expect(runtime.repository.getSnapshot().resources.get(image)?.contentsBase64).toBe('AQI=')
    expect(runtime.repository.getSnapshot().resources.has(main)).toBe(false)
    expect(runtime.repository.getSnapshot().files.has(nextMain)).toBe(false)
    await runtime.repository.undo(main)
    expect(text()).toBe('Original.')
  })

  it('keeps an explicit main-file switch reachable above an external file transaction', async () => {
    const { runtime, workspace, main } = setup()
    const nextMain = `${workspace.rootPath}/chapter.typ`
    runtime.syncWorkspace({
      ...workspace,
      files: {
        [main]: { path: main, contents: 'Original. Typed.' },
        [nextMain]: { path: nextMain, contents: 'New main.' }
      }
    }, { history: 'external' })

    runtime.repository.setMainFilePath(nextMain)
    expect(runtime.repository.getSnapshot().mainFilePath).toBe(nextMain)

    expect((await runtime.repository.undo(nextMain)).status).toBe('applied')
    expect(runtime.repository.getSnapshot().mainFilePath).toBe(main)
    expect(runtime.repository.getSnapshot().files.has(nextMain)).toBe(true)

    expect((await runtime.repository.undo(main)).status).toBe('applied')
    expect(runtime.repository.getSnapshot().files.has(nextMain)).toBe(false)

    expect((await runtime.repository.redo(main)).status).toBe('applied')
    expect(runtime.repository.getSnapshot().files.has(nextMain)).toBe(true)
    expect(runtime.repository.getSnapshot().mainFilePath).toBe(main)

    expect((await runtime.repository.redo(main)).status).toBe('applied')
    expect(runtime.repository.getSnapshot().mainFilePath).toBe(nextMain)
  })

  it('rejects atomic history when a resource was changed independently after admission', async () => {
    const { runtime, workspace, main, image, text } = setup()
    const files = { [main]: { path: main, contents: 'External.' } }
    runtime.syncWorkspace({ ...workspace, files, resources: {} }, { history: 'external' })
    runtime.repository.replaceBaseline({ mainFilePath: main, files: { [main]: 'External.' },
      resources: { [image]: { path: image, kind: 'data', contentsBase64: 'Bw==' } } })
    expect((await runtime.repository.undo(main)).status).toBe('conflict')
    expect(text()).toBe('External.')
    expect(runtime.repository.getSnapshot().resources.get(image)?.contentsBase64).toBe('Bw==')
  })
})
