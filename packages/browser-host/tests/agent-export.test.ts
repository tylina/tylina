import { describe, expect, test, vi } from 'vitest'

import { createAgentExport } from '../src/agent/export'

describe('browser Agent export', () => {
  test.each(['pptx-visual', 'pptx-editable'] as const)(
    'publishes %s at the exact requested single-file destination',
    async (format) => {
      const rootPath = '/drafts/export'
      const snapshot = {
        rootPath,
        mainFilePath: `${rootPath}/main.typ`,
        activeSourceFilePath: `${rootPath}/main.typ`,
        files: { [`${rootPath}/main.typ`]: { contents: '= Slides' } },
        resources: {},
        folders: [],
        filePaths: [`${rootPath}/main.typ`]
      }
      const apply = vi.fn(async () => ({ files: [] }))
      const workspace = {
        snapshot: () => snapshot,
        sourceIdentity: () => ({ rootPath, sourceRevision: 1 }),
        apply
      }
      const bytes = Uint8Array.from([0x50, 0x4b, 0x03, 0x04])
      const control = vi.fn(async () => ({
        kind: 'export-document' as const,
        format,
        paths: [],
        prepared: {
          workspaceRootPath: rootPath,
          mainFilePath: `${rootPath}/main.typ`,
          format,
          extension: 'pptx',
          response: { path: null, data: null },
          dataBytes: bytes,
          destination: null,
          reveal: false
        }
      }))
      const signal = new AbortController().signal

      await expect(createAgentExport(
        workspace as never,
        control as never,
        signal
      )({
        mainFile: 'main.typ',
        format,
        destination: 'exports/review.pptx',
        overwrite: false,
        ppi: 144
      })).resolves.toEqual({
        kind: 'export-document',
        format,
        paths: ['exports/review.pptx']
      })
      expect(apply).toHaveBeenCalledWith([
        expect.objectContaining({
          file: 'exports/review.pptx',
          bytes
        })
      ], signal)
    }
  )

  test('rejects a PPTX directory destination before compiling', async () => {
    const control = vi.fn()
    const workspace = {
      snapshot: () => ({ rootPath: '/drafts/export' })
    }
    await expect(createAgentExport(
      workspace as never,
      control as never,
      new AbortController().signal
    )({
      mainFile: 'main.typ',
      format: 'pptx-visual',
      destination: 'exports/slides',
      overwrite: false,
      ppi: 144
    })).rejects.toThrow('.pptx destination')
    expect(control).not.toHaveBeenCalled()
  })

  test('rejects an export compiled for an earlier canonical source revision', async () => {
    const rootPath = '/drafts/export'
    const snapshot = {
      rootPath,
      mainFilePath: `${rootPath}/main.typ`,
      activeSourceFilePath: `${rootPath}/main.typ`,
      files: { [`${rootPath}/main.typ`]: { contents: '= Slides' } },
      resources: {}
    }
    let sourceRevision = 1
    const apply = vi.fn()
    const workspace = {
      snapshot: () => snapshot,
      sourceIdentity: () => ({ rootPath, sourceRevision }),
      apply
    }
    const control = vi.fn(async () => {
      sourceRevision += 1
      return {
        kind: 'export-document' as const,
        format: 'pdf' as const,
        paths: [],
        prepared: {
          workspaceRootPath: rootPath,
          mainFilePath: `${rootPath}/main.typ`,
          format: 'pdf' as const,
          extension: 'pdf',
          response: { path: null, data: null },
          dataBytes: new Uint8Array([1]),
          destination: null,
          reveal: false
        }
      }
    })

    await expect(createAgentExport(
      workspace as never,
      control as never,
      new AbortController().signal
    )({
      mainFile: 'main.typ',
      format: 'pdf',
      destination: 'exports/review.pdf',
      overwrite: false,
      ppi: 144
    })).rejects.toThrow('workspace changed while export was pending')
    expect(apply).not.toHaveBeenCalled()
  })
})
