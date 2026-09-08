import { describe, expect, test, vi } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  resolveDocumentCollapsedSourceFeedback,
  type DocumentCollapsedSourceFeedbackProvider
} from '../../../../../packages/editor/src/document/feedback-resolution'

describe('document collapsed source feedback resolution', () => {
  test('a retired caret query does not enqueue a follow-up position lookup', async () => {
    const workspace = createWorkspaceState({ rootPath: '/workspace', mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': 'x' } })
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    const point = { path: workspace.mainFilePath, offset: 0, line: 0, column: 0 }
    const provider = {
      documentTargetForSourceOffset: vi.fn(async () => {
        await pending
        return { kind: 'text' as const, range: { filePath: workspace.mainFilePath, start: point, end: point } }
      }),
      renderedPositionsForSourceOffset: vi.fn(async () => [])
    } satisfies DocumentCollapsedSourceFeedbackProvider
    const controller = new AbortController()
    const operation = resolveDocumentCollapsedSourceFeedback({ documentIntelligence: provider, workspace,
      filePath: workspace.mainFilePath, offset: 0, signal: controller.signal })
    const rejection = expect(operation).rejects.toMatchObject({ name: 'AbortError' })
    controller.abort()
    release()
    await rejection
    expect(provider.documentTargetForSourceOffset).toHaveBeenCalledOnce()
    expect(provider.renderedPositionsForSourceOffset).not.toHaveBeenCalled()
  })

  test('prefers provider visible structure semantics over rendered text positions inside math', async () => {
    const source = '$ x + y $\nAfter.\n'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': source
      }
    })
    const mathStart = source.indexOf('$ x + y $')
    const mathEnd = source.indexOf('\nAfter.')
    const mathTextOffset = source.indexOf('x')
    const provider = {
      documentTargetForSourceOffset: vi.fn(async () => ({
        kind: 'visibleStructure' as const,
        range: {
          filePath: workspace.mainFilePath,
          start: {
            path: workspace.mainFilePath,
            line: 0,
            column: 0,
            offset: mathStart
          },
          end: {
            path: workspace.mainFilePath,
            line: 0,
            column: mathEnd,
            offset: mathEnd
          }
        }
      })),
      renderedPositionsForSourceOffset: vi.fn(async () => [
        {
          pageIndex: 0,
          x: 80,
          y: 96,
          height: 16,
          kind: 'text' as const
        }
      ])
    } satisfies DocumentCollapsedSourceFeedbackProvider

    const result = await resolveDocumentCollapsedSourceFeedback({
      documentIntelligence: provider,
      workspace,
      filePath: workspace.mainFilePath,
      offset: mathTextOffset
    })

    expect(result).toEqual({
      kind: 'target',
      target: {
        kind: 'visibleStructure',
        range: {
          filePath: workspace.mainFilePath,
          start: {
            path: workspace.mainFilePath,
            line: 0,
            column: 0,
            offset: mathStart
          },
          end: {
            path: workspace.mainFilePath,
            line: 0,
            column: mathEnd,
            offset: mathEnd
          }
        }
      }
    })
    expect(provider.documentTargetForSourceOffset).toHaveBeenCalledOnce()
    expect(provider.renderedPositionsForSourceOffset).not.toHaveBeenCalled()
  })

  test('uses rendered text positions only after the provider confirms an editable text target', async () => {
    const source = 'Alpha\n'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': source
      }
    })
    const textOffset = source.indexOf('p')
    const provider = {
      documentTargetForSourceOffset: vi.fn(async () => ({
        kind: 'text' as const,
        range: {
          filePath: workspace.mainFilePath,
          start: {
            path: workspace.mainFilePath,
            line: 0,
            column: textOffset,
            offset: textOffset
          },
          end: {
            path: workspace.mainFilePath,
            line: 0,
            column: textOffset,
            offset: textOffset
          }
        }
      })),
      renderedPositionsForSourceOffset: vi.fn(async () => [
        {
          pageIndex: 0,
          x: 88,
          y: 96,
          height: 16,
          kind: 'text' as const
        },
        {
          pageIndex: 0,
          x: 90,
          y: 96,
          height: 16,
          kind: 'element' as const
        }
      ])
    } satisfies DocumentCollapsedSourceFeedbackProvider

    await expect(
      resolveDocumentCollapsedSourceFeedback({
        documentIntelligence: provider,
        workspace,
        filePath: workspace.mainFilePath,
        offset: textOffset
      })
    ).resolves.toEqual({
      kind: 'positions',
      positions: [
        {
          pageIndex: 0,
          x: 88,
          y: 96,
          height: 16,
          kind: 'text'
        }
      ],
      target: {
        kind: 'text',
        range: {
          filePath: workspace.mainFilePath,
          start: {
            path: workspace.mainFilePath,
            line: 0,
            column: textOffset,
            offset: textOffset
          },
          end: {
            path: workspace.mainFilePath,
            line: 0,
            column: textOffset,
            offset: textOffset
          }
        }
      }
    })
    expect(provider.documentTargetForSourceOffset).toHaveBeenCalledBefore(
      provider.renderedPositionsForSourceOffset
    )
  })

  test('reuses the exact provider target that established the current caret', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: '/workspace/main.typ',
      files: { '/workspace/main.typ': 'Alpha\n' }
    })
    const offset = 2
    const target = {
      kind: 'text' as const,
      range: {
        filePath: workspace.mainFilePath,
        start: {
          path: workspace.mainFilePath,
          line: 0,
          column: offset,
          offset
        },
        end: {
          path: workspace.mainFilePath,
          line: 0,
          column: offset,
          offset
        }
      }
    }
    const provider = {
      documentTargetForSourceOffset: vi.fn(),
      renderedPositionsForSourceOffset: vi.fn(async () => [{
        pageIndex: 0,
        x: 20,
        y: 24,
        height: 12,
        kind: 'text' as const
      }])
    } satisfies DocumentCollapsedSourceFeedbackProvider

    await expect(resolveDocumentCollapsedSourceFeedback({
      documentIntelligence: provider,
      workspace,
      filePath: workspace.mainFilePath,
      offset,
      targetHint: {
        workspaceRootPath: workspace.rootPath,
        sourceRevision: workspace.sourceRevision,
        filePath: workspace.mainFilePath,
        offset,
        target
      }
    })).resolves.toMatchObject({
      kind: 'positions',
      target
    })
    expect(provider.documentTargetForSourceOffset).not.toHaveBeenCalled()
    expect(provider.renderedPositionsForSourceOffset).toHaveBeenCalledOnce()
  })

})
