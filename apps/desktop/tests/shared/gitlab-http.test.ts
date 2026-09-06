import { afterEach, expect, test, vi } from 'vitest'
import { GitLabHttp, parseGitLabLocation } from '../../../../packages/repository/src/gitlab'
const location = parseGitLabLocation('https://git.example.org/group/project')
afterEach(() => vi.useRealTimers())

test('a timed-out response body is retried from its beginning once', async () => {
  vi.useFakeTimers()
  const request = vi.fn(async () => request.mock.calls.length === 1
    ? new Response(new ReadableStream({ start(controller) { controller.error(new DOMException('Timed out', 'TimeoutError')) } }))
    : new Response('complete bytes'))
  const pending = new GitLabHttp(request).bytes(location, 'repository/blobs/object/raw', 100, new AbortController().signal)
  const check = expect(pending).resolves.toEqual(new TextEncoder().encode('complete bytes'))
  await vi.runAllTimersAsync(); await check
  expect(request).toHaveBeenCalledTimes(2)
})

test('account cancellation during retry delay cannot send another request anonymously', async () => {
  vi.useFakeTimers()
  const account = new AbortController()
  const request = vi.fn(async () => { throw new TypeError('Network unavailable') })
  const http = new GitLabHttp(request, () => account.signal.aborted ? null : { origin: location.origin, token: 'test-only', signal: account.signal })
  const pending = http.json(location, 'repository/commits/main', new AbortController().signal)
  const check = expect(pending).rejects.toThrow('Disconnected')
  await vi.advanceTimersByTimeAsync(0)
  account.abort(new Error('Disconnected'))
  await vi.runAllTimersAsync(); await check
  expect(request).toHaveBeenCalledTimes(1)
})

test('server retries are bounded, and permission or size errors are never retried', async () => {
  vi.useFakeTimers()
  const request = vi.fn(async () => Response.json({}, { status: 503 }))
  const pending = new GitLabHttp(request).json(location, 'repository/commits/main', new AbortController().signal)
  const check = expect(pending).rejects.toThrow('503')
  await vi.runAllTimersAsync(); await check
  expect(request).toHaveBeenCalledTimes(2)
  const forbidden = vi.fn(async () => Response.json({}, { status: 403 }))
  await expect(new GitLabHttp(forbidden).json(location, '', new AbortController().signal)).rejects.toThrow('permission')
  expect(forbidden).toHaveBeenCalledTimes(1)
  const oversized = vi.fn(async () => new Response('too large'))
  await expect(new GitLabHttp(oversized).bytes(location, '', 1, new AbortController().signal)).rejects.toThrow('size')
  expect(oversized).toHaveBeenCalledTimes(1)
})
