import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

test('returns exact inline markup delimiters for explicit boundary deletion', async () => {
  const source = 'Before *strong* and _emph_ after.'
  const strongStart = source.indexOf('strong')
  const strongEnd = strongStart + 'strong'.length
  const workspace = createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath,
    files: {
      [mainFilePath]: source
    }
  })
  const client = createTinymistSidecarClient({
    command: 'cargo',
    args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
    cwd: repoRootPath
  })

  try {
    const opening = await client.documentTargetForSourceOffset({
      workspace,
      filePath: mainFilePath,
      offset: strongStart - 1,
      context: {
        selectedStartOffset: strongStart,
        selectedEndOffset: strongStart,
        originStartOffset: null,
        originEndOffset: null,
        direction: 'left',
        intent: 'delete'
      }
    })
    const closing = await client.documentTargetForSourceOffset({
      workspace,
      filePath: mainFilePath,
      offset: strongEnd + 1,
      context: {
        selectedStartOffset: strongEnd,
        selectedEndOffset: strongEnd,
        originStartOffset: null,
        originEndOffset: null,
        direction: 'right',
        intent: 'delete'
      }
    })

    expect(opening?.kind).toBe('text')
    expect(source.slice(opening?.range.start.offset, opening?.range.end.offset)).toBe('*')
    expect(closing?.kind).toBe('text')
    expect(source.slice(closing?.range.start.offset, closing?.range.end.offset)).toBe('*')

    const outerOpening = await client.documentTargetForSourceOffset({
      workspace,
      filePath: mainFilePath,
      offset: strongStart,
      context: {
        selectedStartOffset: strongStart - 1,
        selectedEndOffset: strongStart - 1,
        originStartOffset: null,
        originEndOffset: null,
        direction: 'right',
        intent: 'delete'
      }
    })
    const outerClosing = await client.documentTargetForSourceOffset({
      workspace,
      filePath: mainFilePath,
      offset: strongEnd,
      context: {
        selectedStartOffset: strongEnd + 1,
        selectedEndOffset: strongEnd + 1,
        originStartOffset: null,
        originEndOffset: null,
        direction: 'left',
        intent: 'delete'
      }
    })
    expect(outerOpening).toMatchObject({
      kind: 'text',
      range: {
        start: { offset: strongStart - 1 },
        end: { offset: strongStart }
      }
    })
    expect(outerClosing).toMatchObject({
      kind: 'text',
      range: {
        start: { offset: strongEnd },
        end: { offset: strongEnd + 1 }
      }
    })

    const trailingSpaceSource = '_emphasis_ '
    const trailingSpaceWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: trailingSpaceSource }
    })
    const trailingSpace = await client.documentTargetForSourceOffset({
      workspace: trailingSpaceWorkspace,
      filePath: mainFilePath,
      offset: trailingSpaceSource.length - 1,
      context: {
        selectedStartOffset: trailingSpaceSource.length,
        selectedEndOffset: trailingSpaceSource.length,
        originStartOffset: null,
        originEndOffset: null,
        direction: 'left',
        intent: 'delete'
      }
    })
    expect(trailingSpace).toMatchObject({
      kind: 'text',
      range: {
        start: { offset: trailingSpaceSource.length - 1 },
        end: { offset: trailingSpaceSource.length - 1 }
      }
    })

    const interstitialSource =
      'Being markup based, it supports *strong* _emphasis_ of text.'
    const interstitialCaret = interstitialSource.indexOf('of text')
    const interstitialSpace = interstitialCaret - 1
    const interstitialWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: interstitialSource }
    })
    const interstitialTarget = await client.documentTargetForSourceOffset({
      workspace: interstitialWorkspace,
      filePath: mainFilePath,
      offset: interstitialSpace,
      context: {
        selectedStartOffset: interstitialCaret,
        selectedEndOffset: interstitialCaret,
        originStartOffset: null,
        originEndOffset: null,
        direction: 'left',
        intent: 'delete'
      }
    })
    expect(interstitialTarget).toMatchObject({
      kind: 'text',
      range: {
        start: { offset: interstitialSpace },
        end: { offset: interstitialSpace }
      }
    })
    const interstitialPlan = await client.prepareSourceEdit({
      workspace: interstitialWorkspace,
      filePath: mainFilePath,
      startOffset: interstitialSpace,
      endOffset: interstitialCaret,
      replacement: ''
    })
    expect(interstitialPlan).toMatchObject({
      replacement: '#[]',
      replaceStartOffset: interstitialSpace,
      replaceEndOffset: interstitialCaret,
      selectionOffset: '#[]'.length
    })
    const safeInterstitialSource =
      interstitialSource.slice(0, interstitialSpace) +
      '#[]' +
      interstitialSource.slice(interstitialCaret)
    await expect(client.validateWorkspace({
      workspace: createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: safeInterstitialSource }
      })
    })).resolves.toMatchObject({ valid: true })

    const adjacentSource = '*strong*_emph_'
    const adjacentCaret = '*strong*'.length
    const adjacentWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: adjacentSource }
    })
    const adjacentPlan = await client.prepareSourceEdit({
      workspace: adjacentWorkspace,
      filePath: mainFilePath,
      startOffset: adjacentCaret - 1,
      endOffset: adjacentCaret,
      replacement: ''
    })
    expect(adjacentPlan).toMatchObject({
      replacement: '\\*strong#[]',
      replaceStartOffset: 0,
      replaceEndOffset: adjacentCaret,
      selectionOffset: '\\*strong#[]'.length
    })
    await expect(client.validateWorkspace({
      workspace: createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: '\\*strong#[]_emph_' }
      })
    })).resolves.toMatchObject({ valid: true })

    const openingPlan = await client.prepareSourceEdit({
      workspace,
      filePath: mainFilePath,
      startOffset: opening!.range.start.offset,
      endOffset: opening!.range.end.offset,
      replacement: ''
    })
    const closingPlan = await client.prepareSourceEdit({
      workspace,
      filePath: mainFilePath,
      startOffset: closing!.range.start.offset,
      endOffset: closing!.range.end.offset,
      replacement: ''
    })

    expect(openingPlan).toMatchObject({
      replacement: 'strong\\*',
      replaceStartOffset: strongStart - 1,
      replaceEndOffset: strongEnd + 1,
      selectionOffset: 0
    })
    expect(closingPlan).toMatchObject({
      replacement: '\\*strong',
      replaceStartOffset: strongStart - 1,
      replaceEndOffset: strongEnd + 1,
      selectionOffset: '\\*strong'.length
    })

    const detachedSource = '\\*中strong\\*'
    const detachedWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: detachedSource }
    })
    const repairedPair = await client.prepareSourceEdit({
      workspace: detachedWorkspace,
      filePath: mainFilePath,
      startOffset: detachedSource.length - 2,
      endOffset: detachedSource.length,
      replacement: '*',
      documentInput: { kind: 'strong', typedText: '*' }
    })
    expect(repairedPair).toMatchObject({
      replacement: '*中strong*',
      replaceStartOffset: 0,
      replaceEndOffset: detachedSource.length,
      selectionOffset: '*中strong*'.length,
      documentInputState: 'complete'
    })
    const repairedOpening = await client.prepareSourceEdit({
      workspace: detachedWorkspace,
      filePath: mainFilePath,
      startOffset: 0,
      endOffset: 2,
      replacement: '*',
      documentInput: { kind: 'strong', typedText: '*' }
    })
    expect(repairedOpening).toMatchObject({
      replacement: '*中strong*',
      replaceStartOffset: 0,
      replaceEndOffset: detachedSource.length,
      selectionOffset: 1,
      documentInputState: 'complete'
    })

    const closingTailSource = '\\*中strong\\*文'
    const closingTailStart = closingTailSource.lastIndexOf('\\*')
    const repairedClosingTail = await client.prepareSourceEdit({
      workspace: createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: closingTailSource }
      }),
      filePath: mainFilePath,
      startOffset: closingTailStart,
      endOffset: closingTailSource.length,
      replacement: '*文',
      documentInput: { kind: 'strong', typedText: '*文' }
    })
    expect(repairedClosingTail).toMatchObject({
      replacement: '*中strong*文',
      replaceStartOffset: 0,
      replaceEndOffset: closingTailSource.length,
      selectionOffset: '*中strong*文'.length,
      documentInputState: 'complete'
    })

    const openingTailSource = '\\*文中strong\\*'
    const repairedOpeningTail = await client.prepareSourceEdit({
      workspace: createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: openingTailSource }
      }),
      filePath: mainFilePath,
      startOffset: 0,
      endOffset: '\\*文'.length,
      replacement: '*文',
      documentInput: { kind: 'strong', typedText: '*文' }
    })
    expect(repairedOpeningTail).toMatchObject({
      replacement: '*文中strong*',
      replaceStartOffset: 0,
      replaceEndOffset: openingTailSource.length,
      selectionOffset: '*文'.length,
      documentInputState: 'complete'
    })

    for (const projectedMarkup of ['\\__emphasis_\\_', '\\**strong*\\*']) {
      const projectedWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: projectedMarkup }
      })
      for (const offset of [0, projectedMarkup.length - 1]) {
        const positions = await client.renderedPositionsForSourceOffset({
          workspace: projectedWorkspace,
          filePath: mainFilePath,
          offset
        })
        expect(positions.length).toBeGreaterThan(0)
        expect(positions.every((position) => position.kind === 'text')).toBe(true)
      }
      const afterClosingPositions = await client.renderedPositionsForSourceOffset({
        workspace: projectedWorkspace,
        filePath: mainFilePath,
        offset: projectedMarkup.length - 1
      })
      const closingBoxes = await client.renderedSelectionBoxesForSourceRange({
        workspace: projectedWorkspace,
        filePath: mainFilePath,
        startOffset: projectedMarkup.length - 2,
        endOffset: projectedMarkup.length
      })
      expect(closingBoxes).toHaveLength(1)
      expect(
        afterClosingPositions.some((position) =>
          Math.abs(position.x - (closingBoxes[0]!.x + closingBoxes[0]!.width)) < 0.001
        ),
        `${projectedMarkup}: positions=${JSON.stringify(afterClosingPositions)}, boxes=${JSON.stringify(closingBoxes)}`
      ).toBe(true)
    }

    const nestedSource = 'Before *_中_* after.'
    const nestedStart = nestedSource.indexOf('*')
    const contentStart = nestedSource.indexOf('中')
    const contentEnd = contentStart + '中'.length
    const nestedWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: nestedSource }
    })
    const emptyingTarget = await client.documentTargetForSourceOffset({
      workspace: nestedWorkspace,
      filePath: mainFilePath,
      offset: contentStart,
      context: {
        selectedStartOffset: contentEnd,
        selectedEndOffset: contentEnd,
        originStartOffset: null,
        originEndOffset: null,
        direction: 'left',
        intent: 'delete'
      }
    })
    expect(emptyingTarget).toMatchObject({
      kind: 'text',
      range: {
        start: { offset: nestedStart },
        end: { offset: nestedStart + '*_中_*'.length }
      }
    })
  } finally {
    client.dispose()
  }
}, 60_000)
