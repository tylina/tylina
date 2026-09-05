import { describe, expect, test, vi } from 'vitest'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  prepareDocumentPasteCandidates,
  type DocumentPasteTargetSnapshot
} from '../../../../../packages/editor/src/clipboard/document-paste-plan'

describe('Document paste planning', () => {
  test('normalizes every candidate to one provider-owned source range', async () => {
    const target = createTarget('#strong[A].')
    const boundaryStart = '#strong[A]'.length
    const prepareSourceEdit = vi.fn(async (request) => {
      const insertedSource =
        request.workspace.files[target.filePath]?.contents ?? ''
      if (request.replacement === 'plain') {
        return {
          replacement: ';.plain',
          replaceStartOffset: boundaryStart,
          replaceEndOffset: insertedSource.length,
          selectionOffset: ';.plain'.length
        }
      }
      return {
        replacement: request.replacement,
        selectionOffset: request.replacement.length
      }
    })

    const result = await prepareDocumentPasteCandidates({
      provider: {
        prepareSourceEdit,
        validateWorkspace: vi.fn().mockResolvedValue({ valid: true })
      } as Pick<
        TylinaApi['documentIntelligence'],
        'prepareSourceEdit' | 'validateWorkspace'
      >,
      target,
      candidates: {
        plain: 'plain',
        markdown: '*rich*',
        typst: null,
        html: null,
        tex: null
      }
    })

    expect(result).toEqual({
      start: boundaryStart,
      end: target.start,
      candidates: {
        plain: ';.plain',
        markdown: '.*rich*',
        typst: null,
        html: null,
        tex: null
      }
    })
    expect(prepareSourceEdit).toHaveBeenCalledTimes(2)
    expect(prepareSourceEdit).toHaveBeenCalledWith(expect.objectContaining({
      filePath: target.filePath,
      startOffset: target.start,
      endOffset: target.start + 'plain'.length,
      replacement: 'plain',
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          [target.filePath]: expect.objectContaining({
            contents: '#strong[A].plain'
          })
        })
      })
    }))
  })

  test('plans duplicate candidate source once and preserves null formats', async () => {
    const target = createTarget('Before After', 'Before '.length, 'Before '.length)
    const prepareSourceEdit = vi.fn(async (request) => ({
      replacement: request.replacement
    }))

    const result = await prepareDocumentPasteCandidates({
      provider: {
        prepareSourceEdit,
        validateWorkspace: vi.fn().mockResolvedValue({ valid: true })
      } as Pick<
        TylinaApi['documentIntelligence'],
        'prepareSourceEdit' | 'validateWorkspace'
      >,
      target,
      candidates: {
        plain: 'same',
        markdown: 'same',
        typst: null,
        html: 'same',
        tex: null
      }
    })

    expect(result).toEqual({
      start: target.start,
      end: target.end,
      candidates: {
        plain: 'same',
        markdown: 'same',
        typst: null,
        html: 'same',
        tex: null
      }
    })
    expect(prepareSourceEdit).toHaveBeenCalledOnce()
  })

  test('keeps valid formats when another candidate does not compile', async () => {
    const target = createTarget('*bold*', targetOffset('*bold*'), targetOffset('*bold*'))
    const validateWorkspace = vi.fn(async ({ workspace }) => ({
      valid: !workspace.files[target.filePath]?.contents.includes('unsafe')
    }))

    const result = await prepareDocumentPasteCandidates({
      provider: {
        prepareSourceEdit: vi.fn(async ({ replacement }) => ({ replacement })),
        validateWorkspace
      } as Pick<
        TylinaApi['documentIntelligence'],
        'prepareSourceEdit' | 'validateWorkspace'
      >,
      target,
      candidates: {
        plain: 'safe',
        markdown: 'unsafe',
        typst: null,
        html: null,
        tex: null
      }
    })

    expect(result.candidates).toEqual({
      plain: 'safe',
      markdown: null,
      typst: null,
      html: null,
      tex: null
    })
    expect(validateWorkspace).toHaveBeenCalledTimes(2)
  })

  test('rejects a provider plan that does not own the optimistic insertion', async () => {
    const target = createTarget('Before After', 'Before '.length, 'Before '.length)

    await expect(prepareDocumentPasteCandidates({
      provider: {
        prepareSourceEdit: vi.fn().mockResolvedValue({
          replacement: 'unsafe',
          replaceStartOffset: target.start + 1,
          replaceEndOffset: target.start + 2
        }),
        validateWorkspace: vi.fn().mockResolvedValue({ valid: true })
      } as Pick<
        TylinaApi['documentIntelligence'],
        'prepareSourceEdit' | 'validateWorkspace'
      >,
      target,
      candidates: {
        plain: 'unsafe',
        markdown: null,
        typst: null,
        html: null,
        tex: null
      }
    })).rejects.toThrow('does not contain the inserted source')
  })

  test('rejects a planned candidate that fails real workspace validation', async () => {
    const target = createTarget('*bold*', targetOffset('*bold*'), targetOffset('*bold*'))

    await expect(prepareDocumentPasteCandidates({
      provider: {
        prepareSourceEdit: vi.fn(async ({ replacement }) => ({ replacement })),
        validateWorkspace: vi.fn().mockResolvedValue({ valid: false })
      } as Pick<
        TylinaApi['documentIntelligence'],
        'prepareSourceEdit' | 'validateWorkspace'
      >,
      target,
      candidates: {
        plain: 'unsafe',
        markdown: null,
        typst: null,
        html: null,
        tex: null
      }
    })).rejects.toThrow('does not compile')
  })
})

function targetOffset(source: string): number {
  return source.length - 1
}

function createTarget(
  source: string,
  start = source.length,
  end = source.length
): DocumentPasteTargetSnapshot {
  const filePath = '/untitled/main.typ'
  return {
    workspace: {
      rootPath: '/untitled',
      mainFilePath: filePath,
      sourceRevision: 0,
      renderGeneration: 0,
      resources: {},
      files: {
        [filePath]: { path: filePath, contents: source }
      }
    },
    filePath,
    start,
    end,
    expectedSource: source,
    expectedRevision: 0
  }
}
