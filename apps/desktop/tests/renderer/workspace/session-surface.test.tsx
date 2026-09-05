// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, test } from 'vitest'

import {
  resolveWorkspaceSessionSurfaceKind,
  WorkspaceSessionRestoringSurface
} from '../../../../../packages/editor/src/workspace/session-surface'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

describe('Workspace session surface', () => {
  test('does not expose the temporary editor workspace before session restore', () => {
    expect(
      resolveWorkspaceSessionSurfaceKind({
        hasLoadedWorkspaceSession: false,
        isBrowsingWorkspaceWithoutMain: false
      })
    ).toBe('restoring')
  })

  test('chooses the real workspace surface only after session restore', () => {
    expect(
      resolveWorkspaceSessionSurfaceKind({
        hasLoadedWorkspaceSession: true,
        isBrowsingWorkspaceWithoutMain: true
      })
    ).toBe('workspace-empty')
    expect(
      resolveWorkspaceSessionSurfaceKind({
        hasLoadedWorkspaceSession: true,
        isBrowsingWorkspaceWithoutMain: false
      })
    ).toBe('editor')
  })

  test('renders a blank non-preview surface while restoring', () => {
    const container = document.createElement('div')
    const root = createRoot(container)

    act(() => root.render(<WorkspaceSessionRestoringSurface />))

    expect(container.querySelector('[data-testid="workspace-session-restoring"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="document-preview"]')).toBeNull()
    expect(container.querySelector('[data-testid="preview-loading"]')).toBeNull()

    act(() => root.unmount())
  })
})
