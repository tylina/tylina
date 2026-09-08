import { describe, expect, test, vi } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceApi } from '@tylina/editor-host/source-editor-language-service'
import { createSourceEditorLanguageServiceSession } from '../../../../../packages/editor/src/source-editor/language-service/session'

describe('export language service session', () => {
  test.each([
    { rootPath: '/project', fileName: 'main.typ', providerPath: '/project/main.typ' },
    { rootPath: '/drafts/test', fileName: '中文 #%.typ', providerPath: '/untitled/drafts/test/中文 #%.typ' }
  ])('syncs memory source and exports the provider path $providerPath without writing', async ({ rootPath, fileName, providerPath }) => {
    const api: SourceEditorLanguageServiceApi = {
      cancelRequest: vi.fn(async () => undefined),
      request: vi.fn(async (request) => {
        if (request.method === 'workspace/executeCommand') {
          const command = (request.params as { command?: string }).command
          if (command === 'tinymist.exportPdf') {
            return {
              path: null,
              data: Buffer.from('%PDF-current-source').toString('base64')
            }
          }
        }
        return { capabilities: {} }
      }),
      notify: vi.fn(async () => undefined),
      onNotification: vi.fn(() => () => undefined)
    }
    const workspace = createWorkspaceState({
      rootPath,
      mainFilePath: `${rootPath}/${fileName}`,
      files: {
        [`${rootPath}/${fileName}`]: '#import "chapter.typ": body\n#body\n',
        [`${rootPath}/chapter.typ`]: '#let body = [Unsaved chapter]\n'
      }
    })
    const session = createSourceEditorLanguageServiceSession({ api })

    const response = await session.exportDocument({
      workspace,
      command: 'tinymist.exportPdf',
      options: { pages: ['1-2'] }
    })

    expect(response).toEqual({
      path: null,
      data: Buffer.from('%PDF-current-source').toString('base64')
    })
    expect(vi.mocked(api.notify).mock.calls.map(([message]) => message.method)).toEqual([
      'initialized',
      'textDocument/didOpen',
      'textDocument/didOpen'
    ])
    expect(vi.mocked(api.request).mock.calls.at(-1)?.[0]).toEqual({
      method: 'workspace/executeCommand',
      params: {
        command: 'tinymist.exportPdf',
        arguments: [
          providerPath,
          { pages: ['1-2'] },
          { write: false, open: false }
        ]
      }
    })
  })
})
