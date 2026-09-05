import { describe, expect, test } from 'vitest'

import {
  resolveWorkspaceAgentMessageFlushInterval
} from '../../../../../packages/editor/src/workspace-agent/message-flush-policy'

describe('workspace Agent message flush policy', () => {
  test('keeps a focused composer responsive', () => {
    expect(resolveWorkspaceAgentMessageFlushInterval({
      isVisible: true,
      hasAgentFocus: true
    })).toBe(100)
  })

  test('reduces transcript competition while Document owns focus', () => {
    expect(resolveWorkspaceAgentMessageFlushInterval({
      isVisible: true,
      hasAgentFocus: false
    })).toBe(300)
  })

  test('coalesces hidden transcript work most aggressively', () => {
    expect(resolveWorkspaceAgentMessageFlushInterval({
      isVisible: false,
      hasAgentFocus: false
    })).toBe(500)
  })
})
