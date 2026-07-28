import { describe, expect, test } from 'vitest'

import {
  projectWorkspaceAgentUsage
} from '../../../src/main/workspace-agent/usage'

describe('workspace agent usage projection', () => {
  test('keeps bounded context state and normalized cumulative cost', () => {
    expect(projectWorkspaceAgentUsage({
      used: 53_000,
      size: 200_000,
      cost: {
        amount: 0.045,
        currency: ' usd ',
        _meta: { ignored: 'does not cross the boundary' }
      },
      _meta: { ignored: true }
    })).toEqual({
      used: 53_000,
      size: 200_000,
      cost: {
        amount: 0.045,
        currency: 'USD'
      }
    })
  })

  test('drops invalid cost without losing valid context state', () => {
    expect(projectWorkspaceAgentUsage({
      used: 12_000,
      size: 0,
      cost: {
        amount: Number.POSITIVE_INFINITY,
        currency: 'USD'
      }
    })).toEqual({
      used: 12_000,
      size: 0,
      cost: null
    })
  })

  test('rejects unsafe or invalid context counts', () => {
    expect(projectWorkspaceAgentUsage({
      used: -1,
      size: 200_000
    })).toBeNull()
    expect(projectWorkspaceAgentUsage({
      used: 1.5,
      size: 200_000
    })).toBeNull()
    expect(projectWorkspaceAgentUsage({
      used: Number.MAX_SAFE_INTEGER + 1,
      size: 200_000
    })).toBeNull()
  })
})
