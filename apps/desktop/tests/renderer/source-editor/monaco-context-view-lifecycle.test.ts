// @vitest-environment happy-dom
import { expect, test } from 'vitest'
// @ts-expect-error Monaco ships no declarations for this internal module; this test exercises our runtime patch.
import { ContextViewHandler } from 'monaco-editor/esm/vs/platform/contextview/browser/contextViewService.js'

test('hidden Monaco context views do not retain a retired editor container', () => {
  const editor = document.createElement('div')
  document.body.append(editor)
  const layout = {
    mainContainer: editor, activeContainer: editor,
    onDidLayoutContainer: () => ({ dispose() {} }),
    getContainer: () => editor
  }
  const handler = new ContextViewHandler(layout)
  try {
    // A window-long service must not attach its initially hidden view to a transient editor.
    expect(handler.contextView.getViewElement().parentElement).toBe(document.body)
    handler.showContextView({
      getAnchor: () => ({ x: 1, y: 1 }),
      render: () => ({ dispose() {} })
    }, editor)
    expect(handler.contextView.getViewElement().parentElement).toBe(editor)
    handler.hideContextView()
    editor.remove()
    expect(handler.contextView.getViewElement().parentElement).toBe(document.body)
    const next = document.createElement('div')
    document.body.append(next)
    handler.showContextView({ getAnchor: () => ({ x: 1, y: 1 }), render: () => ({ dispose() {} }) }, next)
    expect(handler.contextView.getViewElement().parentElement).toBe(next)
    handler.hideContextView()
    next.remove()
  } finally { handler.dispose(); editor.remove() }
})
