import { expect, test } from 'vitest'
import { browserAgentUsageSchema, createBrowserAgentUsage, projectBrowserAgentUsage, recordBrowserAgentUsage } from '../../../../packages/browser-host/src/agent/usage'

test('reported token totals survive missing counts and model changes without inventing context capacity', () => {
  const empty = createBrowserAgentUsage(true)
  const missing = recordBrowserAgentUsage(empty, 'first-model', null)
  expect(projectBrowserAgentUsage(missing)).toBeNull()
  const first = recordBrowserAgentUsage(missing, 'first-model', { input: 100, output: 20, total: 120 })
  const second = recordBrowserAgentUsage(first, 'second-model', { input: 180, output: 40, total: 220 })
  const projection = projectBrowserAgentUsage(second)!
  expect(projection).toEqual({ kind: 'requests', cost: null,
    last: { model: 'second-model', input: 180, output: 40, total: 220 },
    session: { attempts: 3, reported: 2, complete: false, input: 280, output: 60, total: 340 } })
  expect(empty.attempts).toBe(0)
  expect(first.total).toBe(120)
  projection.last.input = 999
  expect(second.last?.input).toBe(180)
  expect(recordBrowserAgentUsage(second, 'second-model', null).total).toBe(340)
})

test('old histories stay explicitly incomplete and corrupt ledgers fail validation', () => {
  const old = recordBrowserAgentUsage(createBrowserAgentUsage(false), 'model', { input: 10, output: 3, total: 13 })
  expect(projectBrowserAgentUsage(old)?.session.complete).toBe(false)
  expect(browserAgentUsageSchema.safeParse({ ...old, reported: old.attempts + 1 }).success).toBe(false)
  expect(browserAgentUsageSchema.safeParse({ ...old, input: -1 }).success).toBe(false)
  expect(() => recordBrowserAgentUsage({ ...old, total: Number.MAX_SAFE_INTEGER }, 'model', { input: 10, output: 3, total: 13 })).toThrow()
})
