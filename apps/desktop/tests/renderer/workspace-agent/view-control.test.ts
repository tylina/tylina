import { EMPTY_TYLINA_OWNED_VIEWS } from '@tylina/editor-host/view-control'
import { expect, test, vi } from 'vitest'
import { createViewControl } from '../../../../../packages/editor/src/document-tools/view-control'
import { normalizeTylinaViewChange, normalizeTylinaViewState, type TylinaViewState } from '@tylina/editor-host/view-control'

const state: TylinaViewState = { ...EMPTY_TYLINA_OWNED_VIEWS, mode: 'document', slides: false, workspace: true, agent: false, terminal: null, templates: false }
test('view mutations acknowledge observed UI, not dispatch, and queries remain independent', async () => {
  const control = createViewControl(), apply = vi.fn(), done = vi.fn()
  control.publish({ scope: 'A', state, apply })
  const result = control.set({ target: 'mode', value: 'split' }).then(done)
  await Promise.resolve()
  expect(apply).toHaveBeenCalledOnce()
  expect(done).not.toHaveBeenCalled()
  expect(control.read().mode).toBe('document')
  control.publish({ scope: 'A', state: { ...state, mode: 'split' }, apply })
  await result
  expect(done).toHaveBeenCalledWith({ ...state, mode: 'split' })
})

test('workspace changes reject pending operations and cannot return a replacement workspace state', async () => {
  const control = createViewControl(), apply = vi.fn()
  control.publish({ scope: 'A', state, apply })
  const rejected = expect(control.set({ target: 'agent', value: true })).rejects.toThrow('workspace changed')
  control.publish({ scope: 'B', state: { ...state, agent: true }, apply })
  await rejected
  await expect(control.set({ target: 'agent', value: true }, undefined, 'A')).rejects.toThrow('changing workspaces')
  expect(() => control.read('A')).toThrow('changing workspaces')
  expect(apply).toHaveBeenCalledOnce()
})

test('mounted owners retain their focus lifecycle and obsolete cleanup cannot remove a newer owner', () => {
  const control = createViewControl(), old = vi.fn(), current = vi.fn()
  const unmountOld = control.register('agent', old)
  const unmountCurrent = control.register('agent', current)
  unmountOld()
  control.applyOwned('agent', true)
  expect(current).toHaveBeenCalledWith(true)
  expect(old).not.toHaveBeenCalled()
  unmountCurrent()
  expect(() => control.applyOwned('agent', false)).toThrow('not ready')
})

test('new settings supersede pending opposite values without a serial queue', async () => {
  const control = createViewControl(), apply = vi.fn()
  control.publish({ scope: 'A', state, apply })
  const old = expect(control.set({ target: 'agent', value: true })).rejects.toThrow('superseded')
  const current = control.set({ target: 'agent', value: false })
  expect(apply).toHaveBeenLastCalledWith({ target: 'agent', value: false })
  control.publish({ scope: 'A', state, apply })
  await old
  await expect(current).resolves.toEqual(state)
})

test('unavailable, cancelled, disposed and unobserved requests settle without late replay', async () => {
  const control = createViewControl(10), apply = vi.fn()
  control.publish({ scope: 'A', state, apply })
  await expect(control.set({ target: 'terminal', value: true })).rejects.toThrow('unavailable')
  const signal = AbortSignal.abort()
  await expect(control.set({ target: 'agent', value: true }, signal)).rejects.toThrow()
  expect(apply).not.toHaveBeenCalled()
  const cancellation = new AbortController()
  const cancelled = expect(control.set({ target: 'agent', value: true }, cancellation.signal)).rejects.toThrow('cancelled')
  cancellation.abort()
  await cancelled
  await expect(control.set({ target: 'mode', value: 'split' })).rejects.toThrow('did not confirm')
  const disposed = expect(control.set({ target: 'agent', value: true })).rejects.toThrow('view or workspace changed')
  control.reset()
  await disposed
  expect(() => control.read()).toThrow('unavailable')
  expect(normalizeTylinaViewState(state)).toEqual(state)
  expect(normalizeTylinaViewChange({ target: 'mode', value: true })).toBeNull()
  expect(normalizeTylinaViewChange({ target: 'agent', value: true, token: 'secret' })).toBeNull()
})

test('nested surfaces publish observed values and stale owners cannot overwrite or remove their replacements', async () => {
  const control = createViewControl(), oldApply = vi.fn(), apply = vi.fn()
  control.publish({ scope: 'A', state, apply(change) {
    if (change.target === 'zoom') control.applyOwned('zoom', change.value)
  } })
  expect(control.read().zoom).toBeNull()
  const old = control.registerOwned('zoom', oldApply)
  old.publish(1)
  const current = control.registerOwned('zoom', apply)
  current.publish(1.5)
  old.publish(9); old.dispose()
  expect(control.read().zoom).toBe(1.5)
  const done = vi.fn()
  const pending = control.set({ target: 'zoom', value: 1 }).then(done)
  expect(apply).toHaveBeenCalledWith(1)
  expect(oldApply).not.toHaveBeenCalled()
  expect(done).not.toHaveBeenCalled()
  current.publish(1)
  await pending
  expect(done).toHaveBeenCalledWith({ ...state, zoom: 1 })
  const unmounted = expect(control.set({ target: 'zoom', value: 2 })).rejects.toThrow('no longer available')
  current.dispose()
  await unmounted
  expect(control.read().zoom).toBeNull()
})

test('view schemas reject mismatched enums, out-of-range zoom and incomplete state', () => {
  for (const change of [
    { target: 'sidebarTool', value: 'labels' }, { target: 'workspaceView', value: 'files' },
    { target: 'history', value: 'git' }, { target: 'history', value: 'closed' }, { target: 'zoom', value: 1.5 }
  ]) expect(normalizeTylinaViewChange(change)).toEqual(change)
  for (const change of [
    { target: 'sidebarTool', value: 'files' }, { target: 'workspaceView', value: 'labels' },
    { target: 'history', value: false }, { target: 'zoom', value: 0 }, { target: 'zoom', value: Infinity },
    { target: 'zoom', value: 11 }, { target: 'zoom', value: 'reset' }
  ]) expect(normalizeTylinaViewChange(change)).toBeNull()
  expect(normalizeTylinaViewState({ ...state, zoom: 11 })).toBeNull()
  expect(normalizeTylinaViewState({ ...state, sidebarTool: 'labels', zoom: 1.5, history: 'edits' })).toMatchObject({
    sidebarTool: 'labels', zoom: 1.5, history: 'edits'
  })
})
