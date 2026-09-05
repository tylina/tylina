import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

export interface SourceEditorHistoryCommandTarget {
  addAction(descriptor: monaco.editor.IActionDescriptor): monaco.IDisposable
}

export function registerSourceEditorHistoryCommands({
  editor,
  undo,
  redo
}: {
  editor: SourceEditorHistoryCommandTarget
  undo: () => unknown
  redo: () => unknown
}): monaco.IDisposable[] {
  return [
    editor.addAction({
      id: 'tylina.workspace.undo',
      label: 'Undo workspace source edit',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyZ],
      run: () => {
        void undo()
      }
    }),
    editor.addAction({
      id: 'tylina.workspace.redo',
      label: 'Redo workspace source edit',
      keybindings: [
        monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyZ,
        monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyY
      ],
      run: () => {
        void redo()
      }
    })
  ]
}
