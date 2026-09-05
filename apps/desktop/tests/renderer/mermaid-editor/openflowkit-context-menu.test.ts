import { describe, expect, it } from 'vitest'

import { clampOpenFlowKitMenuPosition } from
  '../../../../../packages/editor/src/mermaid-editor/openflowkit/context-menu'

describe('OpenFlowKit context menu placement', () => {
  it('keeps the menu inside the visible viewport', () => {
    expect(clampOpenFlowKitMenuPosition({
      requested: { x: 790, y: 590 },
      menuSize: { width: 220, height: 260 },
      viewport: { width: 800, height: 600 }
    })).toEqual({ x: 568, y: 328 })
  })

  it('keeps a safe inset when the requested point is outside the viewport', () => {
    expect(clampOpenFlowKitMenuPosition({
      requested: { x: -40, y: -20 },
      menuSize: { width: 180, height: 120 },
      viewport: { width: 800, height: 600 }
    })).toEqual({ x: 12, y: 12 })
  })
})
