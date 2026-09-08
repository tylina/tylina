// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { MonacoSourceEditor } from '../../../../../packages/editor/src/source-editor/monaco/ui'

vi.mock('../../../../../packages/editor/src/app/editor-host', () => ({ useEditorHost: () => ({}) }))
vi.mock('../../../../../packages/editor/src/source-editor/monaco/typst-config', () => ({
  configureMonaco: vi.fn(), getTylinaMonacoTheme: () => 'vs',
  TYLINA_MONACO_CARET_ANIMATION_OPTIONS: {}, TYLINA_MONACO_SCROLLBAR_SIZE_PX: 10
}))

test('a model retired between render and passive mount never reaches the editor constructor', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const uri = monaco.Uri.parse('file:///retired/main.typ')
  const model = monaco.editor.createModel('old workspace', 'plaintext', uri)
  const create = vi.spyOn(monaco.editor, 'create').mockImplementation((_container, options) => {
    options?.model?.getValue()
    throw new Error('Unexpected editor mount')
  })
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => {
      root.render(<MonacoSourceEditor model={model}
        sourceDocument={{ uri: uri.toString(), filePath: '/retired/main.typ', languageId: 'typst',
          version: 1, text: 'old workspace' }}
        sourceSelection={null} diagnosticMarkers={[]} languageServiceSession={null}
        isLanguageServiceDocumentSynced={false} isActive={false} insertionRequest={null}
        onActivate={vi.fn()} onCompositionStart={vi.fn()} onCompositionEnd={vi.fn()}
        onUndo={vi.fn()} onRedo={vi.fn()} onSelectSourceRange={vi.fn()}
        onCaretViewportRectChange={vi.fn()} onInsertionApplied={vi.fn()} />)
      model.dispose()
    })
    expect(create).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
    create.mockRestore()
    model.dispose()
  }
})
