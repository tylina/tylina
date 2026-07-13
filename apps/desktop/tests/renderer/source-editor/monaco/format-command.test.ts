import { describe, expect, test, vi } from 'vitest'

import {
  formatActiveMonacoEditor,
  registerMonacoFormattingTarget
} from '../../../../src/renderer/src/source-editor/monaco/format-command'

describe('active Monaco format command', () => {
  test('runs Monaco document formatting on the latest active source surface', () => {
    const firstRun = vi.fn()
    const secondRun = vi.fn()
    const first = registerMonacoFormattingTarget(createEditor(firstRun))
    const second = registerMonacoFormattingTarget(createEditor(secondRun))
    first.activate()
    second.activate()

    expect(formatActiveMonacoEditor()).toBe(true)
    expect(secondRun).toHaveBeenCalledOnce()
    expect(firstRun).not.toHaveBeenCalled()

    second.dispose()
    expect(formatActiveMonacoEditor()).toBe(true)
    expect(firstRun).toHaveBeenCalledOnce()
    first.dispose()
  })

  test('does nothing without an active Source or Lens Monaco editor', () => {
    expect(formatActiveMonacoEditor()).toBe(false)
  })
})

function createEditor(run: () => void) {
  return {
    focus: () => undefined,
    getAction: (id: string) => id === 'editor.action.formatDocument' ? { run } : null
  }
}
