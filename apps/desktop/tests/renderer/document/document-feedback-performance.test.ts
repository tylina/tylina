import { describe, expect, it, vi } from 'vitest'

import {
  measureDocumentFeedbackQuery
} from '../../../../../packages/editor/src/document/document-feedback-performance'

describe('document feedback performance measurement', () => {
  it('does not observe or delay the normal path when profiling is disabled', async () => {
    const operation = vi.fn(async () => 'mapped')

    await expect(
      measureDocumentFeedbackQuery(undefined, 'positions-query', operation)
    ).resolves.toBe('mapped')
    expect(operation).toHaveBeenCalledOnce()
  })

  it('reports an opt-in provider query without changing its result', async () => {
    const observer = vi.fn()

    await expect(
      measureDocumentFeedbackQuery(observer, 'selection-query', async () => [1])
    ).resolves.toEqual([1])
    expect(observer).toHaveBeenCalledWith({
      phase: 'selection-query',
      durationMs: expect.any(Number)
    })
  })

  it('does not let a profiling observer break document feedback', async () => {
    const observer = vi.fn(() => {
      throw new Error('observer failure')
    })
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    await expect(
      measureDocumentFeedbackQuery(observer, 'target-query', async () => 'target')
    ).resolves.toBe('target')
  })
})
