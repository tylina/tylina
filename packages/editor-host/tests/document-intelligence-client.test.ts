import { createWorkspaceState } from '@tylina/document-intelligence'
import type { TinymistClient } from '@tylina/document-intelligence/protocol'
import { expect, test, vi } from 'vitest'

import { createDocumentIntelligenceHost } from '../src/document-intelligence-client'

test('cancels a browser-host Eval request through its provider request ID', async () => {
  let requestSignal: AbortSignal | undefined
  const evaluateExpression = vi.fn((
    _request: unknown,
    signal?: AbortSignal
  ) => {
    requestSignal = signal
    return new Promise<never>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
  })
  const client = { evaluateExpression } as unknown as TinymistClient
  const host = createDocumentIntelligenceHost(client)
  const workspace = createWorkspaceState({
    rootPath: '/project',
    mainFilePath: '/project/main.typ',
    files: { '/project/main.typ': '= Main' }
  })

  const pending = host.evaluateExpression({
    requestId: 'export-eval-1',
    workspace,
    expression: 'query(heading)'
  })
  await host.cancelRequest('export-eval-1')

  expect(requestSignal?.aborted).toBe(true)
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(evaluateExpression).toHaveBeenCalledWith(
    { workspace, expression: 'query(heading)' },
    requestSignal
  )
})
