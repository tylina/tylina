// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { SourceEditorLanguageServiceApi } from '@tylina/editor-host/source-editor-language-service'
import {
  createInitialEditorState,
  createSourcePaneState,
  type EditorState
} from '../../../../../../packages/editor/src/editor/state'
import { useSourceEditorLanguageServiceSession } from '../../../../../../packages/editor/src/source-editor/language-service/use-session'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => root.unmount())
  }
})

describe('Source editor language service session lifecycle', () => {
  test('does not create or sync a session for the temporary startup workspace', async () => {
    const api: SourceEditorLanguageServiceApi = {
      cancelRequest: vi.fn(async () => undefined),
      request: vi.fn(async () => ({ capabilities: {} })),
      notify: vi.fn(async () => undefined),
      onNotification: vi.fn(() => () => undefined)
    }
    const editorState: EditorState = {
      ...createInitialEditorState('#let value = 1'),
      mode: 'split',
      activeEditingSurface: 'source'
    }
    const container = document.createElement('div')
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <SessionHarness
          api={api}
          editorState={editorState}
          isWorkspaceSessionReady={false}
        />
      )
    })

    expect(api.onNotification).not.toHaveBeenCalled()
    expect(api.request).not.toHaveBeenCalled()
    expect(api.notify).not.toHaveBeenCalled()

    await act(async () => {
      root.render(
        <SessionHarness
          api={api}
          editorState={editorState}
          isWorkspaceSessionReady
        />
      )
    })

    expect(api.onNotification).toHaveBeenCalledTimes(1)
    expect(api.request).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'initialize' })
    )
  })
})

function SessionHarness({
  api,
  editorState,
  isWorkspaceSessionReady
}: {
  api: SourceEditorLanguageServiceApi
  editorState: EditorState
  isWorkspaceSessionReady: boolean
}) {
  useSourceEditorLanguageServiceSession({
    api,
    editorState,
    transientSourceLanguageContext: null,
    sourcePaneState: createSourcePaneState(editorState),
    isWorkspaceSessionReady,
    isBrowsingWorkspaceWithoutMain: false
  })
  return null
}
