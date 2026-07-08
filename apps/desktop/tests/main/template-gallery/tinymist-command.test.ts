import { describe, expect, test, vi } from 'vitest'

import { createTemplateTinymistCommandExecutor } from '../../../src/main/template-gallery/tinymist-command'
import type { SourceEditorLanguageService } from '../../../src/main/source-editor/language-service-ipc'

describe('template gallery tinymist command executor', () => {
  test('initializes the template workspace once before executing commands', async () => {
    const service: SourceEditorLanguageService = {
      request: vi.fn(async (method: string) => {
        if (method === 'initialize') {
          return { capabilities: {} }
        }
        return { ok: true }
      }),
      notify: vi.fn(async () => undefined),
      onNotification: vi.fn(() => () => undefined)
    }
    const executeCommand = createTemplateTinymistCommandExecutor({
      service,
      rootPath: '/tmp/tylina/v1'
    })

    await expect(executeCommand('tinymist.doInitTemplate', ['@preview/foo:1.0.0', '/tmp/out']))
      .resolves.toEqual({ ok: true })
    await executeCommand('tinymist.doInitTemplate', ['@preview/bar:1.0.0', '/tmp/out'])

    expect(service.request).toHaveBeenNthCalledWith(
      1,
      'initialize',
      expect.objectContaining({
        rootPath: '/tmp/tylina/v1',
        workspaceFolders: [
          expect.objectContaining({
            name: 'Tylina Templates'
          })
        ]
      })
    )
    expect(service.notify).toHaveBeenCalledOnce()
    expect(service.request).toHaveBeenCalledTimes(3)
    expect(service.request).toHaveBeenNthCalledWith(2, 'workspace/executeCommand', {
      command: 'tinymist.doInitTemplate',
      arguments: ['@preview/foo:1.0.0', '/tmp/out']
    })
  })

  test('retries initialization after a failed initialize request', async () => {
    const service: SourceEditorLanguageService = {
      request: vi
        .fn()
        .mockRejectedValueOnce(new Error('failed'))
        .mockResolvedValueOnce({ capabilities: {} })
        .mockResolvedValueOnce({ ok: true }),
      notify: vi.fn(async () => undefined),
      onNotification: vi.fn(() => () => undefined)
    }
    const executeCommand = createTemplateTinymistCommandExecutor({
      service,
      rootPath: '/tmp/tylina/v1'
    })

    await expect(executeCommand('tinymist.doInitTemplate', [])).rejects.toThrow('failed')
    await expect(executeCommand('tinymist.doInitTemplate', [])).resolves.toEqual({ ok: true })

    expect(service.request).toHaveBeenNthCalledWith(
      2,
      'initialize',
      expect.objectContaining({ rootPath: '/tmp/tylina/v1' })
    )
  })
})
