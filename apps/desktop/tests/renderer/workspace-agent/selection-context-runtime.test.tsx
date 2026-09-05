// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, test } from 'vitest'

import {
  createInitialEditorState,
  createSourceRangeForSelection
} from '../../../../../packages/editor/src/editor/state'
import {
  useWorkspaceAgentSelectionBridge
} from '../../../../../packages/editor/src/workspace-agent/selection-context'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

describe('workspace Agent selection bridge', () => {
  test('separates a panel reveal from an explicit selection request', () => {
    const state = createInitialEditorState('First')
    const filePath = state.workspace.mainFilePath
    const selectedSourceRange = createSourceRangeForSelection({
      source: 'First',
      mainFilePath: filePath,
      selection: { start: 0, end: 5 }
    })
    let bridge!: ReturnType<typeof useWorkspaceAgentSelectionBridge>
    const container = document.createElement('div')
    const root = createRoot(container)

    function Harness(): null {
      bridge = useWorkspaceAgentSelectionBridge({
        workspace: state.workspace,
        selectedSourceRange
      })
      return null
    }

    act(() => root.render(<Harness />))
    act(() => bridge.requestOpen())
    expect(bridge.openRequest).toMatchObject({
      id: 1,
      attachment: null
    })

    act(() => bridge.requestOpenWithSelection())
    expect(bridge.openRequest).toMatchObject({
      id: 2,
      attachment: {
        kind: 'selection',
        source: 'First'
      }
    })
    act(() => root.unmount())
  })
})
