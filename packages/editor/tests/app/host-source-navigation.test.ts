import { describe, expect, test, vi } from 'vitest'
import type { SourceEditSurfaceRequest } from '../../src/editor/source-edit-surface'
import { createHostSourceSurfaceResolver } from '../../src/app/host-source-navigation'

const range: SourceEditSurfaceRequest['range'] = {
  filePath: '/workspace/chapter.typ',
  start: { path: '/workspace/chapter.typ', offset: 3, line: 0, column: 3 },
  end: { path: '/workspace/chapter.typ', offset: 7, line: 0, column: 7 }
}

describe('host source navigation', () => {
  test('routes a source selection to the host with the original UTF-16 offsets and file path', () => {
    const open = vi.fn()
    const local = vi.fn(() => true)
    const resolve = createHostSourceSurfaceResolver({ open }, local)
    expect(resolve({ range })).toBe(true)
    expect(open).toHaveBeenCalledExactlyOnceWith({
      filePath: range.filePath,
      range: { start: 3, end: 7 }
    })
    expect(local).not.toHaveBeenCalled()
  })

  test('keeps typed trigger replacements and caret selection on the existing edit surface', () => {
    const open = vi.fn()
    const local = vi.fn(() => true)
    const request = {
      range,
      initialEdit: { replacement: '$汉字$', selection: { start: 1, end: 3 } }
    }
    expect(createHostSourceSurfaceResolver({ open }, local)(request)).toBe(true)
    expect(open).not.toHaveBeenCalled()
    expect(local).toHaveBeenCalledExactlyOnceWith(request)
  })

  test('offers automatic Document feedback to the local surface before host navigation', () => {
    const open = vi.fn()
    const local = vi.fn(() => true)
    const request = { range, activation: 'automatic-document-feedback' as const }

    expect(createHostSourceSurfaceResolver({ open }, local)(request)).toBe(true)
    expect(local).toHaveBeenCalledExactlyOnceWith(request)
    expect(open).not.toHaveBeenCalled()
  })

  test('preserves local resolver acceptance and rejection when the host owns no source editor', () => {
    const local = vi.fn(() => false)
    const resolve = createHostSourceSurfaceResolver(undefined, local)
    expect(resolve({ range })).toBe(false)
    local.mockReturnValueOnce(true)
    expect(resolve({ range })).toBe(true)
  })
})
