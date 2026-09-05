import { describe, expect, test } from 'vitest'

import type {
  WorkspaceAgentEvent
} from '@tylina/editor-host/workspace-agent'
import {
  resolveWorkspaceAgentEventPriority
} from '../../../../../packages/editor/src/workspace-agent/event-priority'

describe('workspace Agent event priority', () => {
  test('defers a batch containing only streamed message chunks', () => {
    expect(resolveWorkspaceAgentEventPriority([
      event('message-chunk'),
      event('message-chunk')
    ])).toBe('deferred')
  })

  test('keeps lifecycle, permission, and mixed batches urgent', () => {
    expect(resolveWorkspaceAgentEventPriority([
      event('message-chunk'),
      event('session-state')
    ])).toBe('urgent')
    expect(resolveWorkspaceAgentEventPriority([
      event('permission')
    ])).toBe('urgent')
    expect(resolveWorkspaceAgentEventPriority([])).toBe('urgent')
  })
})

function event(type: WorkspaceAgentEvent['type']): WorkspaceAgentEvent {
  return { type } as WorkspaceAgentEvent
}
