// @vitest-environment happy-dom

import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type {
  ExternalEditTransitionPreviewPatch
} from '../../../../../packages/editor/src/editor/state'
import {
  EditorInteractionShell
} from '../../../../../packages/editor/src/workspace/editor-interaction-shell'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  root = null
})

describe('external edit interaction lock', () => {
  test('locks and blurs the editor while leaving the terminal surface interactive', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const onCopy = vi.fn()
    const onCut = vi.fn()
    const onPaste = vi.fn()
    const render = (transition: ExternalEditTransitionPreviewPatch | null) => (
      <EditorInteractionShell
        agentSelectionContext={null}
        agentOpenRequest={{ id: 0, attachment: null, skillId: null }}
        workspaceRootPath="/workspace"
        resolvedTheme="light"
        onAgentOpenChange={() => undefined}
        onTerminalOpenChange={() => undefined}
        onTerminalMaximizedChange={() => undefined}
        externalEditTransition={transition}
        onCopy={onCopy}
        onCut={onCut}
        onPaste={onPaste}
      >
        <input data-testid="editor-input" />
      </EditorInteractionShell>
    )

    await act(async () => root?.render(render(null)))
    const input = container.querySelector<HTMLInputElement>('[data-testid="editor-input"]')!
    input.focus()
    expect(document.activeElement).toBe(input)

    await act(async () => root?.render(render(createTransition())))
    expect(document.activeElement).not.toBe(input)
    const editorKey = new KeyboardEvent('keydown', {
      key: 'a',
      bubbles: true,
      cancelable: true
    })
    input.dispatchEvent(editorKey)
    expect(editorKey.defaultPrevented).toBe(true)

    const terminalPanel = container.querySelector<HTMLElement>('.workspaceTerminalPanel')!
    const terminalKey = new KeyboardEvent('keydown', {
      key: 'a',
      bubbles: true,
      cancelable: true
    })
    terminalPanel.dispatchEvent(terminalKey)
    expect(terminalKey.defaultPrevented).toBe(false)
  })
})

function createTransition(): ExternalEditTransitionPreviewPatch {
  const filePath = '/workspace/main.typ'
  return {
    kind: 'external-edit-transition-preview',
    sessionId: 1,
    draftRevision: 1,
    phaseIndex: 0,
    phaseCount: 2,
    phase: 'remove',
    typing: false,
    filePath,
    draftFiles: { [filePath]: '= Old\n' },
    focusKind: 'heading',
    focusPreview: '= Old',
    focusRange: {
      filePath,
      start: { path: filePath, offset: 0, line: 0, column: 0 },
      end: { path: filePath, offset: 5, line: 0, column: 5 }
    },
    originalCompileStatus: 'success'
  }
}
