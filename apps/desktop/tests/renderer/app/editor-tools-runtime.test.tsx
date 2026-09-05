// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ConnectedEditorToolsRuntime } from '../../../../../packages/editor/src/app/editor-tools-runtime'
import { LocaleProvider } from '../../../../../packages/editor/src/app/locale'
import {
  createInitialEditorState,
  createSourcePaneState
} from '../../../../../packages/editor/src/editor/state'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  document.body.replaceChildren()
})

describe('connected editor tools runtime', () => {
  test('opens the existing Fonts modal for a Quick Insert controller request', async () => {
    const state = createInitialEditorState('= Notes')
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const renderRuntime = (browserOpenRequestId: number) => (
      <LocaleProvider>
        <ConnectedEditorToolsRuntime
          api={undefined}
          session={null}
          workspace={state.workspace}
          document={createSourcePaneState(state).document}
          compileStatus={null}
          fontPreamble={{
            browserOpenRequestId,
            insert: vi.fn(),
            successfulInsertionCount: 0,
            toolState: {
              stage: 'idle',
              issue: null,
              draft: null,
              pages: []
            }
          }}
          onCopy={vi.fn()}
        />
      </LocaleProvider>
    )

    await act(async () => root.render(renderRuntime(0)))
    expect(container.querySelector('.fontBrowser')).toBeNull()

    await act(async () => root.render(renderRuntime(1)))
    expect(container.querySelector('.fontBrowser')).not.toBeNull()

    act(() => root.unmount())
  })
})
