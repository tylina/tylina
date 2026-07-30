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
