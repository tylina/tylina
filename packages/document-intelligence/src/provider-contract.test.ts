import { describe, expect, test, vi } from 'vitest'

import {
  createRenderedHit,
  resolveDocumentTargetForHit,
  resolveSourceRangeForHit,
  type DocumentHitTargetProvider,
  type DocumentIntelligenceProvider,
  type RenderedHit,
  type SourceRange
} from './index'

describe('rendered hit contract', () => {
  test('contains only page coordinates and render metadata', () => {
    const hit = createRenderedHit({
      pageIndex: 1,
      pagePoint: { x: 42, y: 80 },
      pageSize: { width: 595, height: 842 },
      pageOffset: { x: 0, y: 900 },
      renderGeneration: 7,
      sourceRevision: 11
    })

    expect(hit).toEqual({
      pageIndex: 1,
      pagePoint: { x: 42, y: 80 },
      pageSize: { width: 595, height: 842 },
      pageOffset: { x: 0, y: 900 },
      renderGeneration: 7,
      sourceRevision: 11
    })
    expect(JSON.stringify(hit)).not.toContain('textContent')
    expect(JSON.stringify(hit)).not.toContain('visibleText')
    expect(JSON.stringify(hit)).not.toContain('domTextIndex')
  })

  test('rejects visible text and DOM text fields at runtime', () => {
    expect(() =>
      createRenderedHit({
        pageIndex: 0,
        pagePoint: { x: 10, y: 10 },
        pageSize: { width: 100, height: 100 },
        pageOffset: { x: 0, y: 0 },
        renderGeneration: 1,
        sourceRevision: 1,
        textContent: 'Do not map from SVG text'
      })
    ).toThrow(/rendered hit must not include/i)
  })
})

describe('source range resolution', () => {
  const currentHit: RenderedHit = {
    pageIndex: 0,
    pagePoint: { x: 20, y: 30 },
    pageSize: { width: 100, height: 100 },
    pageOffset: { x: 0, y: 0 },
    renderGeneration: 3,
    sourceRevision: 5
  }

  test('returns provider unavailable without fabricating a source range', async () => {
    await expect(
      resolveSourceRangeForHit({
        provider: null,
        hit: currentHit,
        currentRenderGeneration: 3,
        currentSourceRevision: 5
      })
    ).resolves.toEqual({ status: 'provider-unavailable' })
  })

  test('forwards the explicit nearest-hit mode without changing hit identity', async () => {
    const range: SourceRange = {
      filePath: '/workspace/main.typ',
      start: { path: '/workspace/main.typ', line: 0, column: 5, offset: 5 },
      end: { path: '/workspace/main.typ', line: 0, column: 5, offset: 5 }
    }
    const provider: DocumentIntelligenceProvider = {
      resolveSourceRangeForHit: vi.fn().mockResolvedValue(range)
    }

    await expect(
      resolveSourceRangeForHit({
        provider,
        hit: currentHit,
        mode: 'nearest',
        currentRenderGeneration: 3,
        currentSourceRevision: 5
      })
    ).resolves.toEqual({ status: 'resolved', range })
    expect(provider.resolveSourceRangeForHit).toHaveBeenCalledWith(currentHit, 'nearest')
  })

  test('forwards provider-backed nearest-hit file candidates without changing hit identity', async () => {
    const range: SourceRange = {
      filePath: '/workspace/main.typ',
      start: { path: '/workspace/main.typ', line: 0, column: 5, offset: 5 },
      end: { path: '/workspace/main.typ', line: 0, column: 5, offset: 5 }
    }
    const provider: DocumentIntelligenceProvider = {
      resolveSourceRangeForHit: vi.fn().mockResolvedValue(range)
    }
    const allowedFilePaths = ['/workspace/main.typ']

    await expect(
      resolveSourceRangeForHit({
        provider,
        hit: currentHit,
        mode: 'nearest',
        allowedFilePaths,
        currentRenderGeneration: 3,
        currentSourceRevision: 5
      })
    ).resolves.toEqual({ status: 'resolved', range })
    expect(provider.resolveSourceRangeForHit).toHaveBeenCalledWith(
      currentHit,
      'nearest',
      allowedFilePaths
    )
  })

  test('does not call source mapping for stale render generations', async () => {
    const provider: DocumentIntelligenceProvider = {
      resolveSourceRangeForHit: vi.fn()
    }

    await expect(
      resolveSourceRangeForHit({
        provider,
        hit: currentHit,
        currentRenderGeneration: 4,
        currentSourceRevision: 5
      })
    ).resolves.toEqual({
      status: 'stale-render',
      hitRenderGeneration: 3,
      currentRenderGeneration: 4,
      hitSourceRevision: 5,
      currentSourceRevision: 5
    })
    expect(provider.resolveSourceRangeForHit).not.toHaveBeenCalled()
  })

  test('does not call source mapping when the source revision changed after render', async () => {
    const provider: DocumentIntelligenceProvider = {
      resolveSourceRangeForHit: vi.fn()
    }

    await expect(
      resolveSourceRangeForHit({
        provider,
        hit: currentHit,
        currentRenderGeneration: 3,
        currentSourceRevision: 6
      })
    ).resolves.toEqual({
      status: 'stale-render',
      hitRenderGeneration: 3,
      currentRenderGeneration: 3,
      hitSourceRevision: 5,
      currentSourceRevision: 6
    })
    expect(provider.resolveSourceRangeForHit).not.toHaveBeenCalled()
  })
})

describe('document point target resolution', () => {
  const currentHit: RenderedHit = {
    pageIndex: 0,
    pagePoint: { x: 20, y: 30 },
    pageSize: { width: 100, height: 100 },
    pageOffset: { x: 0, y: 0 },
    renderGeneration: 3,
    sourceRevision: 5
  }
  const range: SourceRange = {
    filePath: '/workspace/main.typ',
    start: { path: '/workspace/main.typ', line: 0, column: 5, offset: 5 },
    end: { path: '/workspace/main.typ', line: 0, column: 5, offset: 5 }
  }

  test('returns one provider-classified target for the rendered hit', async () => {
    const result = {
      hitRange: range,
      target: { kind: 'text' as const, range }
    }
    const provider: DocumentHitTargetProvider = {
      documentTargetForHit: vi.fn().mockResolvedValue(result)
    }
    const allowedFilePaths = ['/workspace/main.typ']

    await expect(resolveDocumentTargetForHit({
      provider,
      hit: currentHit,
      mode: 'nearest',
      allowedFilePaths,
      currentRenderGeneration: 3,
      currentSourceRevision: 5
    })).resolves.toEqual({ status: 'resolved', result })
    expect(provider.documentTargetForHit).toHaveBeenCalledWith(
      currentHit,
      'nearest',
      allowedFilePaths
    )
  })

  test('does not query a target after rendered identity becomes stale', async () => {
    const provider: DocumentHitTargetProvider = {
      documentTargetForHit: vi.fn()
    }

    await expect(resolveDocumentTargetForHit({
      provider,
      hit: currentHit,
      currentRenderGeneration: 4,
      currentSourceRevision: 5
    })).resolves.toMatchObject({ status: 'stale-render' })
    expect(provider.documentTargetForHit).not.toHaveBeenCalled()
  })
})
