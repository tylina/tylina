import { expect, test } from 'vitest'
import { normalizePresenterControlRequest, normalizePresenterControlState } from '@tylina/editor-host/presenter-control'
import { normalizeTylinaMcpRendererRequest, normalizeTylinaMcpRendererResponse } from '@tylina/editor-host/tylina-mcp-control'

test('presenter actions require bounded one-based pages and the correct operation identity fields', () => {
  for (const value of [{ action: 'state' }, { action: 'start', page: 2 }, { action: 'stop', operationId: 'current' },
    { action: 'jump', operationId: 'current', page: 1 }]) expect(normalizePresenterControlRequest(value)).toEqual(value)
  for (const value of [{ action: 'state', operationId: 'current' }, { action: 'start', page: 0 },
    { action: 'jump', page: 1 }, { action: 'jump', operationId: 'current', page: 1001 },
    { action: 'stop', operationId: 'current', page: 2 }, { action: 'start', page: NaN }]) {
    expect(normalizePresenterControlRequest(value)).toBeNull()
  }
})

test('the shared wire validates complete presenter lifecycle states without leaking deck bytes', () => {
  const request = { requestId: 'request', workspaceIdentityPath: '/workspace', kind: 'presenter-control', command: { action: 'start', page: 1 } }
  expect(normalizeTylinaMcpRendererRequest(request)).toEqual(request)
  const state = { stage: 'active', operationId: 'current', page: 2, pageCount: 3, audienceFullscreen: false, message: null }
  expect(normalizePresenterControlState({ ...state, deck: 'must not cross the tool boundary' })).toEqual(state)
  const response = { requestId: 'request', ok: true, result: { kind: 'presenter-control', state } }
  expect(normalizeTylinaMcpRendererResponse(response)).toEqual(response)
  for (const change of [{ operationId: null }, { page: 4 }, { pageCount: 0 }, { stage: 'preparing' }, { audienceFullscreen: null }]) {
    expect(normalizePresenterControlState({ ...state, ...change })).toBeNull()
  }
  expect(normalizePresenterControlState({ stage: 'preparing', operationId: 'current', page: null, pageCount: null, audienceFullscreen: null, message: null })).not.toBeNull()
})
