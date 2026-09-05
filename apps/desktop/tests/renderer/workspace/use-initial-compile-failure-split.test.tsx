// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { CompileStatus } from '../../../../../packages/editor/src/editor/state'
import { useInitialCompileFailureSplit } from '../../../../../packages/editor/src/workspace/use-initial-compile-failure-split'

describe('initial compile failure split recovery', () => {
  let root: Root | null = null
  let container: HTMLDivElement | null = null

  afterEach(async () => {
    if (root) {
      await act(async () => root?.unmount())
    }
    container?.remove()
    root = null
    container = null
  })

  test('opens Split once for each workspace session that fails before its first preview', async () => {
    const onOpenSplit = vi.fn()
    await renderHarness({
      compileStatus: 'first-render-pending',
      sessionKey: 'workspace-1',
      onOpenSplit
    })

    await renderHarness({
      compileStatus: 'first-render-failed',
      sessionKey: 'workspace-1',
      onOpenSplit
    })
    await renderHarness({
      compileStatus: 'first-render-pending',
      sessionKey: 'workspace-1',
      onOpenSplit
    })
    await renderHarness({
      compileStatus: 'first-render-failed',
      sessionKey: 'workspace-1',
      onOpenSplit
    })

    expect(onOpenSplit).toHaveBeenCalledOnce()

    await renderHarness({
      compileStatus: 'first-render-failed',
      sessionKey: 'workspace-2',
      onOpenSplit
    })
    expect(onOpenSplit).toHaveBeenCalledTimes(2)
  })

  test('does not open Split for an editing failure after a successful preview', async () => {
    const onOpenSplit = vi.fn()

    await renderHarness({
      compileStatus: 'failed',
      sessionKey: 'workspace-1',
      onOpenSplit
    })

    expect(onOpenSplit).not.toHaveBeenCalled()
  })

  async function renderHarness(props: {
    compileStatus: CompileStatus
    sessionKey: string
    onOpenSplit(): void
  }): Promise<void> {
    if (!container) {
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
    }
    await act(async () => {
      root?.render(<Harness {...props} />)
    })
  }
})

function Harness({
  compileStatus,
  sessionKey,
  onOpenSplit
}: {
  compileStatus: CompileStatus
  sessionKey: string
  onOpenSplit(): void
}): null {
  useInitialCompileFailureSplit({
    compileStatus,
    enabled: true,
    sessionKey,
    onOpenSplit
  })
  return null
}
