import { describe, expect, it, vi } from 'vitest'

import {
  measureDocumentInteraction,
  measureDocumentInteractionPromise
} from '../../../../../packages/editor/src/document/document-interaction-performance'

describe('document interaction performance measurement', () => {
  it('does not observe or defer the normal path when profiling is disabled', async () => {
    const synchronousOperation = vi.fn(() => 'selected')
    const asynchronousOperation = vi.fn(async () => 'mapped')

    expect(
      measureDocumentInteraction(undefined, 'drag-selection-dispatch', synchronousOperation)
    ).toBe('selected')
    await expect(
      measureDocumentInteractionPromise(undefined, 'drag-focus-query', asynchronousOperation)
    ).resolves.toBe('mapped')
  })

  it('reports opt-in synchronous and asynchronous phases', async () => {
    const observer = vi.fn()

    expect(
      measureDocumentInteraction(observer, 'drag-selection-dispatch', () => 'selected')
    ).toBe('selected')
    await expect(
      measureDocumentInteractionPromise(observer, 'drag-anchor-query', async () => 'mapped')
    ).resolves.toBe('mapped')

    expect(observer).toHaveBeenCalledWith({
      phase: 'drag-selection-dispatch',
      durationMs: expect.any(Number)
    })
    expect(observer).toHaveBeenCalledWith({
      phase: 'drag-anchor-query',
      durationMs: expect.any(Number)
    })
  })

  it('does not let a profiling observer break document interactions', async () => {
    const observer = vi.fn(() => {
      throw new Error('observer failure')
    })
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    expect(
      measureDocumentInteraction(observer, 'drag-selection-dispatch', () => 'selected')
    ).toBe('selected')
    await expect(
      measureDocumentInteractionPromise(observer, 'drag-focus-query', async () => 'mapped')
    ).resolves.toBe('mapped')
  })
})
