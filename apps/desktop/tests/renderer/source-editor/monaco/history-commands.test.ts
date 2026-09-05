// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { registerSourceEditorHistoryCommands } from '../../../../../../packages/editor/src/source-editor/monaco/history-commands'

describe('Source editor history commands', () => {
  test('routes Source undo and redo shortcuts through the workspace history owner', async () => {
    const actions: monaco.editor.IActionDescriptor[] = []
    const disposals = [vi.fn(), vi.fn()]
    const undo = vi.fn()
    const redo = vi.fn()

    const registrations = registerSourceEditorHistoryCommands({
      editor: {
        addAction(descriptor) {
          actions.push(descriptor)
          const dispose = disposals[actions.length - 1]
          return { dispose }
        }
      },
      undo,
      redo
    })

    expect(actions.map((action) => action.keybindings)).toEqual([
      [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyZ],
      [
        monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyZ,
        monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyY
      ]
    ])

    await actions[0]?.run(undefined as never)
    await actions[1]?.run(undefined as never)
    expect(undo).toHaveBeenCalledOnce()
    expect(redo).toHaveBeenCalledOnce()

    registrations.forEach((registration) => registration.dispose())
    expect(disposals[0]).toHaveBeenCalledOnce()
    expect(disposals[1]).toHaveBeenCalledOnce()
  })
})
