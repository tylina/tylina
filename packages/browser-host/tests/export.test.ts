import { expect, test, vi } from 'vitest'
import { createBrowserExports } from '../src/export'
import type { BrowserWorkspaceSurface } from '../src/workspace/surface'

function createSurface(): BrowserWorkspaceSurface {
  return {
    chooseFiles: vi.fn(async () => null),
    promptName: vi.fn(async () => null),
    showInfo: vi.fn(async () => undefined),
    download: vi.fn()
  }
}

test('quick PPTX availability and action cross the browser host boundary', () => {
  const exports = createBrowserExports(createSurface())
  const changed = vi.fn()
  const quickPptx = vi.fn()
  const disposeChange = exports.subscribe(changed)
  const disposeQuickPptx = exports.api.onQuickPptx!(quickPptx)

  expect(exports.isQuickPptxAvailable()).toBe(false)
  exports.api.setQuickPptxAvailable!(true)
  expect(exports.isQuickPptxAvailable()).toBe(true)
  expect(changed).toHaveBeenCalledTimes(1)

  exports.api.setQuickPptxAvailable!(true)
  expect(changed).toHaveBeenCalledTimes(1)
  exports.quickPptx()
  expect(quickPptx).toHaveBeenCalledTimes(1)

  disposeQuickPptx()
  disposeChange()
  exports.dispose()
})
