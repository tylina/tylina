import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import { createWorkspaceState } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar visual navigation', () => {
  test('uses visual rows only for transparent source-backed text paths', async () => {
    const source = '#set page(width: 150pt, height: 220pt, margin: 12pt)\n' +
      '#set text(size: 12pt)\n' +
      '😀 Alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima.\n'
    const start = source.indexOf('bravo') + 2
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const [origin] = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: start
      })
      expect(origin).toBeDefined()
      const result = await client.documentTargetForVisualNavigation({
        workspace,
        filePath: mainFilePath,
        offset: start,
        direction: 'down',
        granularity: 'character',
        origin,
        preferredX: origin!.x,
        allowedFilePaths: [mainFilePath],
        context: {
          selectedStartOffset: start,
          selectedEndOffset: start,
          originStartOffset: start,
          originEndOffset: start,
          direction: 'down'
        }
      })

      expect(result?.target.kind).toBe('text')
      expect(result?.target.range.start.line).toBe(2)
      expect(result?.target.range.start.offset).toBeGreaterThan(start)
      expect(result?.position.pageIndex).toBe(0)
      expect(result?.position.y).toBeGreaterThan(origin!.y)
      expect(result?.preferredX).toBe(origin!.x)

      const rawSource = '#set page(width: 260pt, height: 260pt, margin: 12pt)\n' +
        '#show raw.where(block: true): block.with(inset: 12pt)\n' +
        '#block[\n' +
        '  ```md\n' +
        '  something\n' +
        '\n' +
        '  something\n' +
        '  ```\n' +
        ']\n'
      const rawFirstStart = rawSource.indexOf('something\n\n')
      const rawFirstEnd = rawFirstStart + 'something'.length
      const rawBlankStart = rawFirstEnd + 1
      const rawFinalEnd = rawSource.lastIndexOf('something') + 'something'.length
      const rawWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: rawSource }
      })

      const highlightedRawSource =
        '#set page(width: 260pt, height: 180pt, margin: 12pt)\n' +
        '```typ\n' +
        '= Foundations\n' +
        '\n' +
        '== Why source-first?\n' +
        '```\n'
      const highlightedLineStart = highlightedRawSource.indexOf('= Foundations')
      const highlightedLineEnd = highlightedLineStart + '= Foundations'.length
      const highlightedRawWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: highlightedRawSource }
      })
      const highlightedCarets: Array<{ x: number }> = []
      for (const offset of [
        highlightedLineStart,
        highlightedLineStart + 1,
        highlightedLineStart + 2,
        highlightedLineEnd
      ]) {
        const positions = await client.renderedPositionsForSourceOffset({
          workspace: highlightedRawWorkspace,
          filePath: mainFilePath,
          offset
        })
        expect(positions).toHaveLength(1)
        highlightedCarets.push(positions[0]!)
      }
      expect(
        highlightedCarets.every(
          (caret, index) => index === 0 || highlightedCarets[index - 1]!.x < caret.x
        )
      ).toBe(true)

      const highlightedLineEndTarget = await client.documentTargetForSourceOffset({
        workspace: highlightedRawWorkspace,
        filePath: mainFilePath,
        offset: highlightedLineEnd
      })
      expect(highlightedLineEndTarget?.kind).toBe('text')
      expect(highlightedLineEndTarget?.range.start.offset).toBe(highlightedLineEnd)

      const [rawOrigin] = await client.renderedPositionsForSourceOffset({
        workspace: rawWorkspace,
        filePath: mainFilePath,
        offset: rawFirstEnd
      })
      expect(rawOrigin).toBeDefined()
      const rawBlank = await client.documentTargetForVisualNavigation({
        workspace: rawWorkspace,
        filePath: mainFilePath,
        offset: rawFirstEnd,
        direction: 'down',
        granularity: 'character',
        origin: rawOrigin,
        preferredX: rawOrigin!.x,
        allowedFilePaths: [mainFilePath]
      })
      expect(rawBlank?.target.kind).toBe('text')
      expect(rawBlank?.target.range.start.offset).toBe(rawBlankStart)
      expect(rawBlank?.position.x).toBeLessThan(rawOrigin!.x)

      const rawBlankPositions = await client.renderedPositionsForSourceOffset({
        workspace: rawWorkspace,
        filePath: mainFilePath,
        offset: rawBlankStart
      })
      expect(rawBlankPositions).toContainEqual(rawBlank!.position)

      const rawFinal = await client.documentTargetForVisualNavigation({
        workspace: rawWorkspace,
        filePath: mainFilePath,
        offset: rawBlankStart,
        direction: 'down',
        granularity: 'character',
        origin: rawBlank!.position,
        preferredX: rawBlank!.preferredX,
        allowedFilePaths: [mainFilePath]
      })
      expect(rawFinal?.target.kind).toBe('text')
      expect(rawFinal?.target.range.start.offset).toBe(rawFinalEnd)

      const rawBlankFromBelow = await client.documentTargetForVisualNavigation({
        workspace: rawWorkspace,
        filePath: mainFilePath,
        offset: rawFinalEnd,
        direction: 'up',
        granularity: 'character',
        origin: rawFinal!.position,
        preferredX: rawFinal!.preferredX,
        allowedFilePaths: [mainFilePath]
      })
      expect(rawBlankFromBelow?.target.kind).toBe('text')
      expect(rawBlankFromBelow?.target.range.start.offset).toBe(rawBlankStart)
      expect(rawBlankFromBelow?.position).toEqual(rawBlank!.position)

      for (const inlineMarkup of ['*bravo*', '\\**bravo*\\*']) {
        const multilineSource =
          '#set page(width: 150pt, height: 220pt, margin: 12pt)\n' +
          '#set text(size: 12pt)\n' +
          'Alpha\n' +
          `${inlineMarkup}\n` +
          'charlie\n' +
          'delta\n' +
          'echo\n' +
          'foxtrot\n' +
          'golf\n' +
          'hotel.\n'
        const multilineStart = multilineSource.indexOf('Alpha') + 2
        const inlineMarkupStart = multilineSource.indexOf(inlineMarkup)
        const inlineMarkupEnd = inlineMarkupStart + inlineMarkup.length
        const multilineWorkspace = createWorkspaceState({
          rootPath: '/workspace',
          mainFilePath,
          files: { [mainFilePath]: multilineSource }
        })
        const [multilineOrigin] = await client.renderedPositionsForSourceOffset({
          workspace: multilineWorkspace,
          filePath: mainFilePath,
          offset: multilineStart
        })
        expect(multilineOrigin).toBeDefined()
        const multilineDown = await client.documentTargetForVisualNavigation({
          workspace: multilineWorkspace,
          filePath: mainFilePath,
          offset: multilineStart,
          direction: 'down',
          granularity: 'character',
          origin: multilineOrigin,
          preferredX: multilineOrigin!.x,
          allowedFilePaths: [mainFilePath]
        })

        expect(multilineDown?.target.kind).toBe('text')
        expect(multilineDown?.target.range.start.offset).toBeGreaterThan(inlineMarkupEnd)
        expect(multilineDown?.position.y).toBeGreaterThan(multilineOrigin!.y)

        const multilineUp = await client.documentTargetForVisualNavigation({
          workspace: multilineWorkspace,
          filePath: mainFilePath,
          offset: multilineDown!.target.range.start.offset,
          direction: 'up',
          granularity: 'character',
          origin: multilineDown!.position,
          preferredX: multilineOrigin!.x,
          allowedFilePaths: [mainFilePath]
        })

        expect(multilineUp?.target.kind).toBe('text')
        expect(multilineUp?.target.range.start.offset).toBeLessThan(inlineMarkupStart)
        expect(multilineUp?.position.y).toBeLessThan(multilineDown!.position.y)
      }

      const guardedSource = '#set page(width: 260pt, height: 260pt, margin: 12pt)\n' +
        'First visible line.\n' +
        '#set text(size: 18pt)\n' +
        'Second visible line.\n'
      const guardedStart = guardedSource.indexOf('visible line') + 5
      const guardedWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: guardedSource }
      })
      const [guardedOrigin] = await client.renderedPositionsForSourceOffset({
        workspace: guardedWorkspace,
        filePath: mainFilePath,
        offset: guardedStart
      })
      expect(guardedOrigin).toBeDefined()
      const guardedResult = await client.documentTargetForVisualNavigation({
        workspace: guardedWorkspace,
        filePath: mainFilePath,
        offset: guardedStart,
        direction: 'down',
        granularity: 'character',
        origin: guardedOrigin,
        preferredX: guardedOrigin!.x,
        allowedFilePaths: [mainFilePath],
        context: {
          selectedStartOffset: guardedStart,
          selectedEndOffset: guardedStart,
          originStartOffset: guardedStart,
          originEndOffset: guardedStart,
          direction: 'down'
        }
      })

      expect(guardedResult).toBeNull()
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('resolves rendered visual-line and document boundaries', async () => {
    const source = '#set page(width: 180pt, height: 100pt, margin: 12pt)\n' +
      'First paragraph with enough content to establish a visual row.\n\n' +
      'Middle paragraph.\n\n' +
      'Last paragraph.\n'
    const start = source.indexOf('Middle') + 3
    const firstStart = source.indexOf('First')
    const lastStart = source.indexOf('Last')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const [origin] = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: start
      })
      expect(origin).toBeDefined()

      const lineStart = await client.documentTargetForVisualNavigation({
        workspace,
        filePath: mainFilePath,
        offset: start,
        direction: 'left',
        granularity: 'visualLine',
        allowedFilePaths: [mainFilePath]
      })
      const lineEnd = await client.documentTargetForVisualNavigation({
        workspace,
        filePath: mainFilePath,
        offset: start,
        direction: 'right',
        granularity: 'visualLine',
        origin
      })
      const documentStart = await client.documentTargetForVisualNavigation({
        workspace,
        filePath: mainFilePath,
        offset: start,
        direction: 'up',
        granularity: 'document'
      })
      const documentEnd = await client.documentTargetForVisualNavigation({
        workspace,
        filePath: mainFilePath,
        offset: start,
        direction: 'down',
        granularity: 'document'
      })

      expect(lineStart?.target.kind).toBe('text')
      expect(lineStart?.target.range.start.offset).toBeLessThan(start)
      expect(lineEnd?.target.kind).toBe('text')
      expect(lineEnd?.target.range.start.offset).toBeGreaterThan(start)
      expect(lineStart?.position.x).toBeLessThan(lineEnd!.position.x)

      expect(documentStart?.target.kind).toBe('text')
      expect(documentStart?.target.range.start.offset).toBe(firstStart)
      expect(documentEnd?.target.kind).toBe('text')
      expect(documentEnd?.target.range.start.offset).toBeGreaterThanOrEqual(lastStart)
      expect(documentEnd?.position.pageIndex).toBeGreaterThanOrEqual(
        documentStart!.position.pageIndex
      )
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('resolves a downward target after a CRLF blank line', async () => {
    const source = '= Slide 2\r\n\r\n#lorem(65)\r\n\r\n= Slide 3\r\n'
    const structureStart = source.indexOf('#lorem')
    const structureEnd = structureStart + '#lorem(65)'.length
    const selectedOffset = structureStart - 1
    const candidateOffset = structureStart + 1
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const target = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: candidateOffset,
        context: {
          selectedStartOffset: selectedOffset,
          selectedEndOffset: selectedOffset,
          originStartOffset: selectedOffset,
          originEndOffset: selectedOffset,
          direction: 'down'
        }
      })

      expect(target?.kind).toBe('visibleStructure')
      expect(target?.range.start.offset).toBe(structureStart)
      expect(target?.range.end.offset).toBe(structureEnd)
    } finally {
      client.dispose()
    }
  }, 60_000)
})
