import { describe, expect, test, vi } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  createDocumentIntelligenceProviderApi
} from '../../../../../packages/editor/src/document-intelligence/provider-api'

describe('Document intelligence provider API', () => {
  test('projects every workspace request before it reaches the IPC adapter', async () => {
    const mainFilePath = '/project/main.typ'
    const diskResourcePath = '/project/assets/disk-only.png'
    const memoryResourcePath = '/project/assets/pasted.png'
    const workspace = createWorkspaceState({
      rootPath: '/project',
      mainFilePath,
      rootAccess: 'filesystem',
      filePaths: [mainFilePath, diskResourcePath, memoryResourcePath],
      files: { [mainFilePath]: '= Main\n' },
      resources: {
        [diskResourcePath]: {
          path: diskResourcePath,
          kind: 'image'
        },
        [memoryResourcePath]: {
          path: memoryResourcePath,
          kind: 'image',
          contentsBase64: 'cGFzdGVk'
        }
      }
    })
    const compileToSvgPages = vi.fn(async (
      _request: Parameters<TylinaApi['documentIntelligence']['compileToSvgPages']>[0]
    ) => [])
    const api = Object.defineProperty({}, 'compileToSvgPages', {
      configurable: false,
      enumerable: true,
      value: compileToSvgPages,
      writable: false
    }) as unknown as TylinaApi['documentIntelligence']
    const provider = createDocumentIntelligenceProviderApi(api)!

    await provider.compileToSvgPages({ workspace })

    const request = compileToSvgPages.mock.calls[0]?.[0]
    expect(request?.workspace.files).toBe(workspace.files)
    expect(request?.workspace.resources).toEqual({
      [memoryResourcePath]: workspace.resources[memoryResourcePath]
    })
    expect(request?.workspace).not.toHaveProperty('filePaths')
    expect(createDocumentIntelligenceProviderApi(api)).toBe(provider)
    expect(provider.compileToSvgPages).toBe(provider.compileToSvgPages)
  })
})

test('decodes cancellation after crossing the Electron context bridge', async () => {
  const { EngineOperationCancelled } = await import('@tylina/document-intelligence/protocol')
  const api = { async compileToSvgPages() { return { '$tylina:engine-cancelled': true } } } as unknown as TylinaApi['documentIntelligence']
  const provider = createDocumentIntelligenceProviderApi(api)!
  const workspace = createWorkspaceState({ rootPath: '/project', mainFilePath: '/project/main.typ', files: { '/project/main.typ': 'Keep me' } })
  await expect(provider.compileToSvgPages({ workspace })).rejects.toBeInstanceOf(EngineOperationCancelled)
})
