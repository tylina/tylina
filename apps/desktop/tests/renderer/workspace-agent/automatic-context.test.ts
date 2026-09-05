import { describe, expect, test } from 'vitest'

import {
  createWorkspaceAgentAutomaticContextState,
  dismissWorkspaceAgentAutomaticContext,
  reconcileWorkspaceAgentAutomaticContext,
  resolveWorkspaceAgentAutomaticAttachment
} from '../../../../../packages/editor/src/workspace-agent/automatic-context'

const firstContext = {
  key: 'selection:1:0-4',
  attachment: {
    kind: 'selection' as const,
    filePath: 'main.typ',
    startLine: 1,
    endLine: 1,
    source: 'First'
  }
}

describe('workspace Agent automatic context', () => {
  test('keeps a dismissed context hidden until the source context changes', () => {
    const initial = createWorkspaceAgentAutomaticContextState()
    expect(reconcileWorkspaceAgentAutomaticContext(initial, firstContext))
      .toBe(initial)
    let state = reconcileWorkspaceAgentAutomaticContext(initial, firstContext)
    expect(resolveWorkspaceAgentAutomaticAttachment(state, firstContext))
      .toEqual(firstContext.attachment)

    state = dismissWorkspaceAgentAutomaticContext(state, firstContext)
    expect(resolveWorkspaceAgentAutomaticAttachment(state, firstContext))
      .toBeNull()
    expect(reconcileWorkspaceAgentAutomaticContext(state, firstContext))
      .toBe(state)

    const secondContext = {
      ...firstContext,
      key: 'selection:1:6-12',
      attachment: {
        ...firstContext.attachment,
        source: 'Second'
      }
    }
    expect(resolveWorkspaceAgentAutomaticAttachment(state, secondContext))
      .toEqual(secondContext.attachment)
    state = reconcileWorkspaceAgentAutomaticContext(state, secondContext)
    expect(state).toEqual({
      observedKey: secondContext.key,
      dismissedKey: null
    })
  })

  test('treats clearing and reselecting the same range as a new context', () => {
    let state = dismissWorkspaceAgentAutomaticContext(
      reconcileWorkspaceAgentAutomaticContext(
        createWorkspaceAgentAutomaticContextState(),
        firstContext
      ),
      firstContext
    )
    state = reconcileWorkspaceAgentAutomaticContext(state, null)

    expect(resolveWorkspaceAgentAutomaticAttachment(state, firstContext))
      .toEqual(firstContext.attachment)
  })
})
