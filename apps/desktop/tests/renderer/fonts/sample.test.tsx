// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import type { EditorHost } from '@tylina/editor-host'
import { EditorHostProvider } from '../../../../../packages/editor/src/app/editor-host'
import { FontSample } from '../../../../../packages/editor/src/fonts/sample'

test('font previews discard an older render and preserve canonical source', async () => {
  vi.useFakeTimers()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const workspace = createWorkspaceState({ rootPath: '/workspace', mainFilePath: '/workspace/main.typ',
    files: { '/workspace/main.typ': 'Canonical source' } })
  const before = structuredClone(workspace)
  const requests: Array<(pages: Array<{ svg: string }>) => void> = []
  const compileToSvgPages = vi.fn(() => new Promise((resolve) => requests.push(resolve)))
  const host = { documentIntelligence: { compileToSvgPages } } as unknown as EditorHost
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const render = (family: string) => root.render(<EditorHostProvider host={host}><FontSample family={family} workspace={workspace} /></EditorHostProvider>)
  try {
    await act(async () => render('First family'))
    await act(async () => { await vi.advanceTimersByTimeAsync(125) })
    await act(async () => render('Second family'))
    await act(async () => { await vi.advanceTimersByTimeAsync(125) })
    await act(async () => requests[1]([{ svg: '<svg>second preview</svg>' }]))
    await act(async () => requests[0]([{ svg: '<svg>stale preview</svg>' }]))
    expect(decodeURIComponent(container.querySelector('img')!.src)).toContain('second preview')
    expect(workspace).toEqual(before)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
  }
})
