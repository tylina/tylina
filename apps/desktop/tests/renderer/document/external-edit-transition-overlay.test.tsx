// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test } from 'vitest'
import { ExternalEditTransitionOverlay } from '../../../../../packages/editor/src/document/external-edit-transition-overlay'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
test('replaces mapped box geometry in place without remounting the previous highlight', () => {
  const container = document.createElement('div')
  const root = createRoot(container)
  const render = (width: number) => <ExternalEditTransitionOverlay pageIndex={0} pageSize={{ width: 500, height: 700 }}
    phase="add" boxes={[{ pageIndex: 0, x: 10, y: 20, width, height: 18 }]} />
  try {
    act(() => root.render(render(100)))
    const initial = container.querySelector('[data-testid="external-edit-transition-box"]')
    act(() => root.render(render(150)))
    expect(container.querySelector('[data-testid="external-edit-transition-box"]')).toBe(initial)
    expect((initial as HTMLElement).style.width).toBe('30%')
    act(() => root.render(<ExternalEditTransitionOverlay pageIndex={0} pageSize={{ width: 500, height: 700 }} phase={null} boxes={[]} />))
    expect(container.childElementCount).toBe(0)
  } finally { act(() => root.unmount()) }
})

test('only extends highlights within the same mapped typing range, without moving between source nodes', () => {
  const container = document.createElement('div')
  const root = createRoot(container)
  const render = (motionKey: string | null, width: number, pageIndex = 0) =>
    <ExternalEditTransitionOverlay pageIndex={pageIndex} pageSize={{ width: 500, height: 700 }}
      phase="add" motionKey={motionKey} boxes={[{ pageIndex, x: 10, y: 20, width, height: 18 }]} />
  try {
    act(() => root.render(render('paragraph-one', 100)))
    const first = container.querySelector('span')!
    expect(first.dataset.motion).toBeUndefined()
    act(() => root.render(render('paragraph-one', 150)))
    expect(container.querySelector('span')).toBe(first)
    expect(first.dataset.motion).toBe('extend')
    act(() => root.render(render('paragraph-two', 80)))
    expect(first.dataset.motion).toBeUndefined()
    act(() => root.render(render('paragraph-two', 120, 1)))
    expect(container.querySelector('span')!.dataset.motion).toBeUndefined()
    act(() => root.render(render(null, 180, 1)))
    expect(container.querySelector('span')!.dataset.motion).toBeUndefined()
  } finally { act(() => root.unmount()) }
})
