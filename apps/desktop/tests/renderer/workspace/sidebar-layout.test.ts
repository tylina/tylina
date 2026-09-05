import { describe, expect, test } from 'vitest'

import {
  DEFAULT_WORKSPACE_SIDEBAR_WIDTH_PX,
  MAX_WORKSPACE_SIDEBAR_WIDTH_PX,
  MIN_WORKSPACE_SIDEBAR_WIDTH_PX,
  clampWorkspaceSidebarWidth,
  createWorkspaceSidebarMaximumWidth,
  createWorkspaceSidebarWidthFromPointer,
  parseStoredWorkspaceSidebarWidth,
  serializeWorkspaceSidebarWidth
} from '../../../../../packages/editor/src/workspace/sidebar-layout'

describe('workspace sidebar layout', () => {
  test('maps the pointer to an exact clamped sidebar width', () => {
    expect(createWorkspaceSidebarWidthFromPointer({
      clientX: 430,
      containerLeft: 80,
      containerWidth: 1000
    })).toBe(350)
    expect(createWorkspaceSidebarWidthFromPointer({
      clientX: 100,
      containerLeft: 80,
      containerWidth: 1000
    })).toBe(MIN_WORKSPACE_SIDEBAR_WIDTH_PX)
    expect(createWorkspaceSidebarWidthFromPointer({
      clientX: 900,
      containerLeft: 80,
      containerWidth: 1000
    })).toBe(MAX_WORKSPACE_SIDEBAR_WIDTH_PX)
  })

  test('leaves room for the editor when the window narrows', () => {
    expect(createWorkspaceSidebarMaximumWidth(760)).toBe(400)
    expect(clampWorkspaceSidebarWidth(460, 760)).toBe(400)
    expect(createWorkspaceSidebarMaximumWidth(500)).toBe(MIN_WORKSPACE_SIDEBAR_WIDTH_PX)
  })

  test('round-trips persisted widths and rejects invalid values', () => {
    expect(parseStoredWorkspaceSidebarWidth('346', 1000)).toBe(346)
    expect(serializeWorkspaceSidebarWidth(345.6)).toBe('346')
    expect(parseStoredWorkspaceSidebarWidth('invalid', 1000))
      .toBe(DEFAULT_WORKSPACE_SIDEBAR_WIDTH_PX)
    expect(parseStoredWorkspaceSidebarWidth(null, 1000))
      .toBe(DEFAULT_WORKSPACE_SIDEBAR_WIDTH_PX)
  })
})
