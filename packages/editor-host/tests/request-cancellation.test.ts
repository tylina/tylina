import { expect, test, vi } from 'vitest'
import { createRequestCancellationScope, invokeCancellableHostRequest } from '@tylina/editor-host/request-cancellation'

test('host cancellation waits for the admitted work, rejects late success and removes the listener', async () => {
  const signal = new AbortController(), scope = createRequestCancellationScope()
  let finish!: () => void, owned!: AbortSignal
  const cancel = vi.fn(scope.cancel)
  const result = invokeCancellableHostRequest(signal.signal, (id) => scope.run(id, (requestSignal) => {
    owned = requestSignal!
    return new Promise<void>((resolve) => { finish = resolve })
  }), cancel)
  const rejection = expect(result).rejects.toMatchObject({ name: 'AbortError' })
  signal.abort()
  expect(owned.aborted).toBe(true)
  let settled = false
  void result.then(() => { settled = true }, () => { settled = true })
  await Promise.resolve()
  expect(settled).toBe(false)
  finish()
  await rejection
  expect(cancel).toHaveBeenCalledOnce()
  const nextSignal = new AbortController()
  await invokeCancellableHostRequest(nextSignal.signal, (id) => scope.run(id, async () => 'done'), cancel)
  nextSignal.abort()
  expect(cancel).toHaveBeenCalledOnce()
})

test('pre-aborted requests never enter the host and completed IDs cannot cancel unrelated work', async () => {
  const invoke = vi.fn(), cancel = vi.fn()
  await expect(invokeCancellableHostRequest(AbortSignal.abort(), invoke, cancel)).rejects.toMatchObject({ name: 'AbortError' })
  expect(invoke).not.toHaveBeenCalled()
  expect(cancel).not.toHaveBeenCalled()
  const scope = createRequestCancellationScope()
  await scope.run('old', async () => 'done')
  await scope.run('next', async (signal) => {
    await scope.cancel('old')
    expect(signal!.aborted).toBe(false)
  })
})

test('duplicate IDs cannot replace the owner and disposal prevents late success and new work', async () => {
  const scope = createRequestCancellationScope()
  let finish!: () => void
  const result = scope.run('same', () => new Promise<void>((resolve) => { finish = resolve }))
  const rejection = expect(result).rejects.toMatchObject({ name: 'AbortError' })
  await expect(scope.run('same', async () => undefined)).rejects.toThrow('already active')
  scope.dispose()
  finish()
  await rejection
  await expect(scope.run('next', async () => undefined)).rejects.toMatchObject({ name: 'AbortError' })
})
