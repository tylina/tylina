import { describe, expect, test } from 'vitest'

import {
  createRenderedHit,
  createWorkspaceState,
  resolveSourceRangeForHit
} from '../index'
import {
  createTinymistSidecarClient,
  createTinymistSidecarProvider
} from './tinymist-sidecar-provider'

const repoRootPath = decodeURIComponent(new URL('../../../../', import.meta.url).pathname)
const mainFilePath = '/workspace/main.typ'
const greenSvgBase64 =
  'PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMCIgaGVpZ2h0PSIxMCI+PHJlY3Qgd2lkdGg9IjEwIiBoZWlnaHQ9IjEwIiBmaWxsPSIjMDBmZjAwIi8+PC9zdmc+'
const encodeResource = (contents: string): string => Buffer.from(contents, 'utf8').toString('base64')
const caretHitPoint = (position: { x: number; y: number; height: number }): { x: number; y: number } => ({
  x: position.x,
  y: position.y - position.height / 2
})

describe('Tinymist sidecar provider', () => {
  test('prepares open-ended source edits without compiling and preserves UTF-16 offsets', async () => {
    const source = 'A😀中文'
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
      await expect(client.prepareSourceEdit({
        workspace,
        filePath: mainFilePath,
        startOffset: 'A😀'.length,
        endOffset: 'A😀'.length,
        replacement: '#val'
      })).resolves.toEqual({
        replacement: '#val ',
        trailingSeparator: ' '
      })

      const termWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: '/\n' }
      })
      await expect(client.prepareSourceEdit({
        workspace: termWorkspace,
        filePath: mainFilePath,
        startOffset: 0,
        endOffset: 1,
        replacement: '/'
      })).resolves.toEqual({
        replacement: '/ :',
        selectionOffset: 2
      })

      const headingSource = '😀\n==\n'
      const headingStart = '😀\n'.length
      const headingWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: headingSource }
      })
      await expect(client.prepareSourceEdit({
        workspace: headingWorkspace,
        filePath: mainFilePath,
        startOffset: headingStart + 1,
        endOffset: headingStart + 2,
        replacement: '='
      })).resolves.toEqual({
        replacement: '== ',
        selectionOffset: 3,
        replaceStartOffset: headingStart,
        replaceEndOffset: headingStart + 2
      })
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps a rendered hit back to the first repeated source word through the real sidecar', async () => {
    const source = '#set page(margin: 20pt)\nAlpha repeat repeat omega.\n'
    const firstRepeatOffset = source.indexOf('repeat')
    const secondRepeatOffset = source.lastIndexOf('repeat')

    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source
      }
    })
    const provider = createTinymistSidecarProvider({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--'],
      cwd: repoRootPath,
      workspace
    })

    const positions = await provider.renderedPositionsForSourceOffset({
      filePath: mainFilePath,
      offset: firstRepeatOffset + 2
    })
    expect(positions.length).toBeGreaterThan(0)
    expect(positions[0].kind).toBe('text')
    expect(positions[0].height).toBeGreaterThan(0)

    const hit = createRenderedHit({
      pageIndex: positions[0].pageIndex,
      pagePoint: caretHitPoint(positions[0]),
      pageSize: { width: 595, height: 842 },
      pageOffset: { x: 0, y: 0 },
      renderGeneration: workspace.renderGeneration,
      sourceRevision: workspace.sourceRevision
    })
    const resolution = await resolveSourceRangeForHit({
      provider,
      hit,
      currentRenderGeneration: workspace.renderGeneration,
      currentSourceRevision: workspace.sourceRevision
    })

    expect(resolution.status).toBe('resolved')
    if (resolution.status !== 'resolved') {
      return
    }

    expect(resolution.range.filePath).toBe(mainFilePath)
    expect(resolution.range.start.path).toBe(mainFilePath)
    expect(resolution.range.end.path).toBe(mainFilePath)
    expect(resolution.range.start.offset).toBeGreaterThanOrEqual(firstRepeatOffset)
    expect(resolution.range.end.offset).toBeLessThan(secondRepeatOffset)
  }, 60_000)

  test('compiles the workspace to real SVG pages through the sidecar', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: '#set page(margin: 20pt)\n= Tylina\n\nHello real Typst render.\n'
      }
    })
    const provider = createTinymistSidecarProvider({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--'],
      cwd: repoRootPath,
      workspace
    })

    const pages = await provider.compileToSvgPages()

    expect(pages.length).toBeGreaterThan(0)
    expect(pages[0].pageIndex).toBe(0)
    expect(pages[0].pageSize.width).toBeGreaterThan(0)
    expect(pages[0].pageSize.height).toBeGreaterThan(0)
    expect(pages[0].svg).toContain('<svg')
  }, 60_000)

  test('converts JavaScript offsets after Chinese text before querying the real sidecar', async () => {
    const source =
      '#set page(margin: 20pt)\n#set text(size: 16pt)\nEnglish caret sample.\n中文光标样例。\n\n#set text(size: 30pt)\nLarge caret sample.\n'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source
      }
    })
    const provider = createTinymistSidecarProvider({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--'],
      cwd: repoRootPath,
      workspace
    })

    const positions = await provider.renderedPositionsForSourceOffset({
      filePath: mainFilePath,
      offset: source.lastIndexOf('caret')
    })

    expect(positions.length).toBeGreaterThan(0)
    expect(positions[0].height).toBeCloseTo(30)
  }, 60_000)

  test('resolves document targets through the real sidecar client', async () => {
    const source = '#let title = [中文😀]\n\nAlpha\n#rect(width: 40pt, height: 20pt)\n#pagebreak()\nBeta\n\nGamma\n'
    const alphaOffset = source.indexOf('Alpha') + 'Al'.length
    const rectOffset = source.indexOf('#rect')
    const rectInteriorOffset = rectOffset + '#'.length
    const rectEnd = source.indexOf('\n#pagebreak')
    const pagebreakOffset = source.indexOf('#pagebreak')
    const pagebreakInteriorOffset = pagebreakOffset + '#'.length
    const pagebreakEnd = source.indexOf('\nBeta')
    const emptyLineOffset = source.indexOf('\n\n') + 1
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
      const prefixRange = await client.documentPrefixRange({
        workspace,
        filePath: mainFilePath
      })
      const textTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: alphaOffset
      })
      const rectTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: rectInteriorOffset
      })
      const pagebreakTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: pagebreakInteriorOffset
      })
      const emptyLineTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: emptyLineOffset
      })

      expect(prefixRange.start.offset).toBe(0)
      expect(prefixRange.end.offset).toBe(source.indexOf('Alpha'))
      expect(textTarget?.kind).toBe('text')
      expect(textTarget?.range.start.offset).toBe(alphaOffset)
      expect(textTarget?.range.end.offset).toBe(alphaOffset)
      expect(rectTarget?.kind).toBe('visibleStructure')
      expect(source.slice(rectTarget?.range.start.offset, rectTarget?.range.end.offset)).toBe(
        source.slice(rectOffset, rectEnd)
      )
      expect(pagebreakTarget?.kind).toBe('invisibleSource')
      expect(
        source.slice(pagebreakTarget?.range.start.offset, pagebreakTarget?.range.end.offset)
      ).toBe(source.slice(pagebreakOffset, pagebreakEnd))
      expect(emptyLineTarget).toBeNull()
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('resolves only line-start visible structure boundaries through the real sidecar client', async () => {
    const source =
      'Intro\n== 列表\nAlpha #rect(width: 40pt, height: 20pt) Omega\n  #rect(width: 20pt, height: 10pt)\nAfter.\n'
    const headingStart = source.indexOf('==')
    const headingEnd = source.indexOf('\nAlpha')
    const inlineRectStart = source.indexOf('#rect(width: 40pt')
    const indentedRectStart = source.indexOf('#rect(width: 20pt')
    const indentedRectEnd = source.indexOf('\nAfter.')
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
      const headingTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: headingStart
      })
      const inlineRectTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: inlineRectStart
      })
      const indentedRectTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: indentedRectStart
      })

      expect(headingTarget?.kind).toBe('visibleStructure')
      expect(source.slice(headingTarget?.range.start.offset, headingTarget?.range.end.offset)).toBe(
        source.slice(headingStart, headingEnd)
      )
      expect(inlineRectTarget).toBeNull()
      expect(indentedRectTarget?.kind).toBe('visibleStructure')
      expect(
        source.slice(indentedRectTarget?.range.start.offset, indentedRectTarget?.range.end.offset)
      ).toBe(source.slice(indentedRectStart, indentedRectEnd))
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('preserves document delete intent when resolving sidecar document targets', async () => {
    const source = `= Tylina

English Typst preview sample.

中文预览样例，用来验证中英文混排。

== 列表

- 无序列表项
- Nested marker target
  - 子列表项

+ 有序列表项
+ Numbered target

== 结构对象

#rect(fill: blue)[test]

== 数学

Inline math $x + y$ continues with 中文 text.

$ x^2 + y^2 = z^2 $

== Figure and table

#figure(
  rect(width: 80pt, height: 28pt, fill: rgb("#dbeafe"))[Figure text],
  caption: [中英文 figure caption],
) <fig:rect>
`
    const rectStart = source.indexOf('#rect')
    const rectEnd = source.indexOf('\n\n== 数学')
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
      const target = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: rectEnd,
        context: {
          selectedStartOffset: rectEnd,
          selectedEndOffset: rectEnd,
          originStartOffset: null,
          originEndOffset: null,
          direction: 'left',
          intent: 'delete'
        }
      })

      expect(target?.kind).toBe('visibleStructure')
      expect(source.slice(target?.range.start.offset, target?.range.end.offset)).toBe(
        source.slice(rectStart, rectEnd)
      )
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('resolves labeled visible structures as one document target through the real sidecar client', async () => {
    const source =
      '#set page(width: 260pt, height: 180pt, margin: 20pt)\n#figure(\n  rect(width: 80pt, height: 28pt)[Figure text],\n  caption: [中英文 figure caption],\n) <fig:rect>\n\n$ x + y $ <math>\nAfter structures.\n'
    const figureStart = source.indexOf('#figure(')
    const figureEnd = source.indexOf('\n\n$ x + y $')
    const figureBodyOffset = source.indexOf('rect(width')
    const figureLabelOffset = source.indexOf('<fig:rect>')
    const mathStart = source.indexOf('$ x + y $')
    const mathEnd = source.indexOf('\nAfter structures')
    const mathLabelOffset = source.indexOf('<math>')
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
      const figureBodyTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: figureBodyOffset
      })
      const figureLabelTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: figureLabelOffset
      })
      const mathLabelTarget = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: mathLabelOffset
      })

      expect(figureBodyTarget?.kind).toBe('visibleStructure')
      expect(figureLabelTarget?.kind).toBe('visibleStructure')
      expect(
        source.slice(figureBodyTarget?.range.start.offset, figureBodyTarget?.range.end.offset)
      ).toBe(source.slice(figureStart, figureEnd))
      expect(
        source.slice(figureLabelTarget?.range.start.offset, figureLabelTarget?.range.end.offset)
      ).toBe(source.slice(figureStart, figureEnd))
      expect(mathLabelTarget?.kind).toBe('visibleStructure')
      expect(
        source.slice(mathLabelTarget?.range.start.offset, mathLabelTarget?.range.end.offset)
      ).toBe(source.slice(mathStart, mathEnd))
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('resolves label attach targets through the real sidecar client', async () => {
    const source =
      '= Heading label target\n\n#figure(\n  rect(width: 80pt, height: 28pt)[Figure text],\n  caption: [中英文 figure caption],\n)\n\n$ x + y $\n\nPlain paragraph text\n'
    const headingStart = source.indexOf('= Heading')
    const headingEnd = source.indexOf('\n\n#figure')
    const figureStart = source.indexOf('#figure(')
    const figureEnd = source.indexOf('\n\n$ x + y $')
    const mathStart = source.indexOf('$ x + y $')
    const mathEnd = source.indexOf('\n\nPlain')
    const paragraphEnd = source.indexOf('\n', mathEnd + 2)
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
      const headingTarget = await client.labelAttachTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: headingEnd
      })
      const figureTarget = await client.labelAttachTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: figureEnd
      })
      const mathTarget = await client.labelAttachTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: mathEnd
      })
      const paragraphTarget = await client.labelAttachTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: paragraphEnd
      })

      expect(headingTarget?.kind).toBe('visibleStructure')
      expect(source.slice(headingTarget?.range.start.offset, headingTarget?.range.end.offset)).toBe(
        source.slice(headingStart, headingEnd)
      )
      expect(figureTarget?.kind).toBe('visibleStructure')
      expect(source.slice(figureTarget?.range.start.offset, figureTarget?.range.end.offset)).toBe(
        source.slice(figureStart, figureEnd)
      )
      expect(mathTarget?.kind).toBe('visibleStructure')
      expect(source.slice(mathTarget?.range.start.offset, mathTarget?.range.end.offset)).toBe(
        source.slice(mathStart, mathEnd)
      )
      expect(paragraphTarget).toBeNull()
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('resolves provider coarse raw targets through the real sidecar client', async () => {
    const source =
      '中文 prefix\n#show raw.where(block: true): it => rect(width: 100pt, height: 20pt, fill: rgb("#ddeeff"))\n```mermaid\ngraph TD\nA-->B\n```\nAfter.\n'
    const rawStart = source.indexOf('```mermaid')
    const rawEnd = source.indexOf('\nAfter.')
    const rawTextOffset = source.indexOf('graph TD')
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
      const target = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: rawTextOffset
      })

      expect(target?.kind).toBe('providerCoarse')
      expect(source.slice(target?.range.start.offset, target?.range.end.offset)).toBe(
        source.slice(rawStart, rawEnd)
      )
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('resolves selected structure text entry through the real sidecar client', async () => {
    const source =
      '中文 prefix\n#figure(rect(), caption: [Caption]) <label>\nAfter structure.\n'
    const structureStart = source.indexOf('#figure')
    const structureEnd = source.indexOf('\nAfter structure.')
    const captionStart = source.indexOf('Caption')
    const captionEnd = captionStart + 'Caption'.length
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
      const forwardEntry = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: structureEnd,
        context: {
          selectedStartOffset: structureStart,
          selectedEndOffset: structureEnd,
          direction: 'right'
        }
      })
      const downwardEntry = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: structureEnd,
        context: {
          selectedStartOffset: structureStart,
          selectedEndOffset: structureEnd,
          direction: 'down'
        }
      })
      const backwardEntry = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: structureStart,
        context: {
          selectedStartOffset: structureStart,
          selectedEndOffset: structureEnd,
          direction: 'left'
        }
      })
      const upwardEntry = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: structureStart,
        context: {
          selectedStartOffset: structureStart,
          selectedEndOffset: structureEnd,
          direction: 'up'
        }
      })

      expect(forwardEntry?.kind).toBe('text')
      expect(forwardEntry?.range.start.offset).toBe(captionStart)
      expect(forwardEntry?.range.end.offset).toBe(captionStart)
      expect(downwardEntry?.range.start.offset).toBe(captionStart)
      expect(backwardEntry?.kind).toBe('text')
      expect(backwardEntry?.range.start.offset).toBe(captionEnd)
      expect(backwardEntry?.range.end.offset).toBe(captionEnd)
      expect(upwardEntry?.range.start.offset).toBe(captionEnd)
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('does not enter math text through selected structure context', async () => {
    const source = '$ x + y $\nAfter math.\n'
    const mathStart = source.indexOf('$ x + y $')
    const mathEnd = source.indexOf('\nAfter math.')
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
      const forwardEntry = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: mathEnd,
        context: {
          selectedStartOffset: mathStart,
          selectedEndOffset: mathEnd,
          originStartOffset: null,
          originEndOffset: null,
          direction: 'right'
        }
      })

      expect(forwardEntry).toBeNull()
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('enters the next text leaf from a selected structure origin through UTF-16 offsets', async () => {
    const source = `#figure(
  table(
    columns: 3,
    [项目], [English], [数值],
    [A], [sample], [1],
    [B], [中文], [2],
  ),
  caption: [中英文 table caption],
) <tbl:demo>
After.
`
    const structureStart = source.indexOf('#figure(')
    const structureEnd = source.indexOf('\nAfter.')
    const firstCellEnd = source.indexOf('项目') + '项目'.length
    const secondCellStart = source.indexOf('English')
    const captionStart = source.indexOf('中英文 table caption')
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
      const nextEntry = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: structureEnd,
        context: {
          selectedStartOffset: structureStart,
          selectedEndOffset: structureEnd,
          originStartOffset: firstCellEnd,
          originEndOffset: firstCellEnd,
          direction: 'right'
        }
      })

      expect(nextEntry?.kind).toBe('text')
      expect(nextEntry?.range.start.offset).toBe(secondCellStart)
      expect(nextEntry?.range.end.offset).toBe(secondCellStart)

      const afterCaptionStart = await client.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: structureEnd,
        context: {
          selectedStartOffset: structureStart,
          selectedEndOffset: structureEnd,
          originStartOffset: captionStart,
          originEndOffset: captionStart,
          direction: 'down'
        }
      })

      expect(afterCaptionStart).toBeNull()
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps imported file offsets through the real sidecar client', async () => {
    const depFilePath = '/workspace/dep.typ'
    const depSource = '#let dep_text = [Imported 中文 English]\n'
    const importedOffset = depSource.indexOf('English')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: '#import "dep.typ": dep_text\n#dep_text\n',
        [depFilePath]: depSource
      }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const positions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: depFilePath,
        offset: importedOffset
      })
      expect(positions.length).toBeGreaterThan(0)

      const range = await client.resolveSourceRangeForHit({
        workspace,
        hit: createRenderedHit({
          pageIndex: positions[0].pageIndex,
          pagePoint: caretHitPoint(positions[0]),
          pageSize: { width: 595, height: 842 },
          pageOffset: { x: 0, y: 0 },
          renderGeneration: workspace.renderGeneration,
          sourceRevision: workspace.sourceRevision
        })
      })
      expect(range).not.toBeNull()
      if (!range) {
        return
      }

      expect(range.filePath).toBe(depFilePath)
      expect(range.start.path).toBe(depFilePath)
      expect(range.end.path).toBe(depFilePath)
      expect(range.start.offset).toBeLessThanOrEqual(importedOffset)
      expect(range.end.offset).toBeGreaterThanOrEqual(importedOffset)
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps included file offsets and updates included files through the real sidecar client', async () => {
    const chapterFilePath = '/workspace/chapter.typ'
    const mainSource = '#include "chapter.typ"\n'
    const chapterSource = '#set text(size: 14pt)\nIncluded 中文 English from include.\n'
    const includedOffset = chapterSource.indexOf('English')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: mainSource,
        [chapterFilePath]: chapterSource
      }
    })
    const updatedWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: mainSource,
        [chapterFilePath]:
          'Included 中文 English first page.\n#pagebreak()\nIncluded 中文 English second page.\n'
      }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const positions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: chapterFilePath,
        offset: includedOffset
      })
      expect(positions.length).toBeGreaterThan(0)

      const range = await client.resolveSourceRangeForHit({
        workspace,
        hit: createRenderedHit({
          pageIndex: positions[0].pageIndex,
          pagePoint: caretHitPoint(positions[0]),
          pageSize: { width: 595, height: 842 },
          pageOffset: { x: 0, y: 0 },
          renderGeneration: workspace.renderGeneration,
          sourceRevision: workspace.sourceRevision
        })
      })
      expect(range).not.toBeNull()
      if (!range) {
        return
      }

      expect(range.filePath).toBe(chapterFilePath)
      expect(range.start.path).toBe(chapterFilePath)
      expect(range.end.path).toBe(chapterFilePath)
      expect(range.start.offset).toBeLessThanOrEqual(includedOffset)
      expect(range.end.offset).toBeGreaterThanOrEqual(includedOffset)

      const pages = await client.compileToSvgPages({ workspace: updatedWorkspace })
      expect(pages).toHaveLength(2)
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('returns true incremental SVG frames across a long-lived sidecar client session', async () => {
    const source =
      '#set page(width: 220pt, height: 120pt, margin: 10pt)\nFirst page unchanged.\n#pagebreak()\nSecond page before.\n'
    const editedSource =
      '#set page(width: 220pt, height: 120pt, margin: 10pt)\nFirst page unchanged.\n#pagebreak()\nSecond page after.\n'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source
      }
    })
    const updatedWorkspace = {
      ...createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: {
          [mainFilePath]: editedSource
        }
      }),
      sourceRevision: 1
    }
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const firstFrame = await client.compileToIncrementalSvgFrame({
        workspace,
        full: true
      })
      expect(firstFrame.sourceRevision).toBe(0)
      expect(firstFrame.frameKind).toBe('new')
      expect(Buffer.from(firstFrame.frameBase64, 'base64').toString('utf8')).toMatch(/^new,/u)

      const secondFrame = await client.compileToIncrementalSvgFrame({
        workspace: updatedWorkspace,
        full: false
      })
      expect(secondFrame.sourceRevision).toBe(1)
      expect(secondFrame.frameKind).toBe('diff-v1')
      expect(Buffer.from(secondFrame.frameBase64, 'base64').toString('utf8')).toMatch(
        /^diff-v1,/u
      )
      expect(secondFrame.byteLength).toBeGreaterThan(0)
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('passes text and CSV data resources through the real sidecar client and updates them', async () => {
    const textPath = '/workspace/data.txt'
    const csvPath = '/workspace/items.csv'
    const source =
      '#set page(width: 240pt, height: 120pt, margin: 10pt)\n#let note = read("data.txt")\n#let rows = csv("items.csv", row-type: dictionary)\n#note\n#rows.at(0).Name: #rows.at(0).Value\n#if rows.len() > 1 [#pagebreak() #rows.at(1).Name: #rows.at(1).Value]\n'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source
      },
      resources: {
        [textPath]: {
          path: textPath,
          kind: 'data',
          contentsBase64: encodeResource('数据文件 English first.')
        },
        [csvPath]: {
          path: csvPath,
          kind: 'data',
          contentsBase64: encodeResource('Name,Value\n中文键,English value\n')
        }
      }
    })
    const updatedWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source
      },
      resources: {
        [textPath]: {
          path: textPath,
          kind: 'data',
          contentsBase64: encodeResource('数据文件 English updated.')
        },
        [csvPath]: {
          path: csvPath,
          kind: 'data',
          contentsBase64: encodeResource(
            'Name,Value\n中文键,English value\n第二键,English updated value\n'
          )
        }
      }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const firstPages = await client.compileToSvgPages({ workspace })
      expect(firstPages).toHaveLength(1)

      const secondPages = await client.compileToSvgPages({ workspace: updatedWorkspace })
      expect(secondPages).toHaveLength(2)
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('passes SVG workspace resources to the real sidecar client', async () => {
    const assetPath = '/workspace/asset.svg'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]:
          '#set page(width: 80pt, height: 80pt, margin: 8pt)\n#image("asset.svg", width: 20pt)\n'
      },
      resources: {
        [assetPath]: {
          path: assetPath,
          kind: 'image',
          contentsBase64: greenSvgBase64
        }
      }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const pages = await client.compileToSvgPages({ workspace })
      expect(pages.length).toBeGreaterThan(0)
      expect(pages[0].svg).toContain('image')
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps SVG resource image ranges after mixed Chinese and English text through the real sidecar client', async () => {
    const assetPath = '/workspace/asset.svg'
    const source =
      '#set page(width: 180pt, height: 140pt, margin: 10pt)\n#set text(size: 12pt)\n中文说明 English before.\n#image("asset.svg", width: 20pt)\n后续中文 English after.\n'
    const imageStart = source.indexOf('#image')
    const imageEnd = source.indexOf('\n后续中文')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source
      },
      resources: {
        [assetPath]: {
          path: assetPath,
          kind: 'image',
          contentsBase64: greenSvgBase64
        }
      }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const boxes = await client.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: imageStart,
        endOffset: imageEnd
      })
      expect(boxes).toHaveLength(1)
      expect(boxes[0].width).toBeGreaterThanOrEqual(19)
      expect(boxes[0].height).toBeGreaterThanOrEqual(19)

      const range = await client.resolveSourceRangeForHit({
        workspace,
        hit: createRenderedHit({
          pageIndex: boxes[0].pageIndex,
          pagePoint: {
            x: boxes[0].x + boxes[0].width / 2,
            y: boxes[0].y - boxes[0].height / 2
          },
          pageSize: { width: 180, height: 140 },
          pageOffset: { x: 0, y: 0 },
          renderGeneration: workspace.renderGeneration,
          sourceRevision: workspace.sourceRevision
        })
      })
      expect(range).not.toBeNull()
      if (!range) {
        return
      }

      expect(range.filePath).toBe(mainFilePath)
      expect(range.start.offset).toBeLessThanOrEqual(imageStart)
      expect(range.end.offset).toBeGreaterThanOrEqual(imageEnd)
      expect(source.slice(range.start.offset, range.end.offset).trim()).toBe(
        '#image("asset.svg", width: 20pt)'
      )
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps cached preview package output back to source positions and selection boxes', async () => {
    const source =
      '#import "@preview/showybox:2.0.4": showybox\n#set page(width: 260pt, height: 160pt, margin: 16pt)\n#showybox(title: [INFO])[\n  中文 package body with English text.\n]\n'
    const bodyStart = source.indexOf('中文')
    const bodyOffset = source.indexOf('English')
    const bodyEnd = source.indexOf('\n]\n')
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
      const pages = await client.compileToSvgPages({ workspace })
      expect(pages).toHaveLength(1)

      const positions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: bodyOffset
      })
      expect(positions.length).toBeGreaterThan(0)
      expect(positions[0].pageIndex).toBe(0)

      const boxes = await client.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: bodyStart,
        endOffset: bodyEnd
      })
      expect(boxes.some((box) => box.pageIndex === 0 && box.width > 0 && box.height > 0)).toBe(
        true
      )
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps cached CeTZ package output back to mixed Chinese and English text', async () => {
    const source =
      '#import "@preview/cetz:0.4.2": canvas, draw\n#set page(width: 260pt, height: 160pt, margin: 16pt)\n#canvas(length: 1cm, {\n  import draw: *\n  rect((-1, -0.6), (5, 0.9), stroke: blue + 1pt)\n  content((0, 0), [中文 CeTZ English label])\n})\n'
    const labelStart = source.indexOf('中文')
    const labelOffset = source.indexOf('English')
    const labelEnd = labelStart + '中文 CeTZ English label'.length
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
      const pages = await client.compileToSvgPages({ workspace })
      expect(pages).toHaveLength(1)

      const positions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: labelOffset
      })
      expect(positions.length).toBeGreaterThan(0)
      expect(positions[0].pageIndex).toBe(0)

      const boxes = await client.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: labelStart,
        endOffset: labelEnd
      })
      expect(boxes.some((box) => box.pageIndex === 0 && box.width > 0 && box.height > 0)).toBe(
        true
      )
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps cached Fletcher package output back to mixed Chinese and English text', async () => {
    const source =
      '#import "@preview/fletcher:0.5.8" as fletcher: diagram, node, edge\n#set page(width: 260pt, height: 160pt, margin: 16pt)\n#diagram(\n  node-stroke: 1pt,\n  spacing: (2cm, 1.2cm),\n  node((0, 0), [中文 Fletcher English node], shape: rect, fill: rgb("#E3F2FD")),\n  node((1, 0), [Target], shape: rect, fill: rgb("#C8E6C9")),\n  edge((0, 0), (1, 0), "->", label: [flow]),\n)\n'
    const labelStart = source.indexOf('中文')
    const labelOffset = source.indexOf('English')
    const labelEnd = labelStart + '中文 Fletcher English node'.length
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
      const pages = await client.compileToSvgPages({ workspace })
      expect(pages).toHaveLength(1)

      const positions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: labelOffset
      })
      expect(positions.length).toBeGreaterThan(0)
      expect(positions[0].pageIndex).toBe(0)

      const boxes = await client.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: labelStart,
        endOffset: labelEnd
      })
      expect(boxes.some((box) => box.pageIndex === 0 && box.width > 0 && box.height > 0)).toBe(
        true
      )
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps cached Theorion theorem body back to mixed Chinese and English text', async () => {
    const source =
      '#import "@preview/theorion:0.4.0": *\n#show: show-theorion\n#set page(width: 280pt, height: 180pt, margin: 16pt)\n#theorem(title: "中文 English theorem title")[\n  中文 theorem body with English text.\n]\nAfter theorem.\n'
    const bodyStart = source.indexOf('中文 theorem body')
    const bodyOffset = source.indexOf('English text')
    const bodyEnd = bodyStart + '中文 theorem body with English text.'.length
    const theoremStart = source.indexOf('theorem(')
    const theoremEnd = source.indexOf('\nAfter theorem.')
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
      const pages = await client.compileToSvgPages({ workspace })
      expect(pages).toHaveLength(1)

      const positions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: bodyOffset
      })
      expect(positions.length).toBeGreaterThan(0)
      expect(positions[0].pageIndex).toBe(0)

      const boxes = await client.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: bodyStart,
        endOffset: bodyEnd
      })
      expect(boxes.some((box) => box.pageIndex === 0 && box.width > 0 && box.height > 0)).toBe(
        true
      )

      const ranges = await client.selectionLadderForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: bodyOffset,
        endOffset: bodyOffset + 'English'.length
      })
      const theoremRange = ranges.find(
        (range) =>
          range.filePath === mainFilePath &&
          range.start.offset <= theoremStart &&
          theoremEnd <= range.end.offset
      )
      expect(theoremRange).toBeDefined()
      expect(source.slice(theoremRange?.start.offset, theoremRange?.end.offset)).toContain(
        '中文 theorem body with English text.'
      )
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps cached Touying slide content to distinct pages and selection boxes', async () => {
    const source =
      '#import "@preview/touying:0.7.3": *\n#import themes.simple: *\n#show: simple-theme.with(\n  aspect-ratio: "16-9",\n  config-page(width: 320pt, height: 180pt),\n)\n#set text(size: 12pt)\n= 中文 Touying English Deck\n== 中文 First English Slide\n中文 Touying English first slide body.\n== Second Slide\nSecond Touying English slide body.\n'
    const firstBodyStart = source.indexOf('中文 Touying English first')
    const firstBodyOffset = source.indexOf('English first')
    const firstBodyEnd = firstBodyStart + '中文 Touying English first slide body.'.length
    const secondBodyOffset = source.indexOf('English slide body')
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
      const pages = await client.compileToSvgPages({ workspace })
      expect(pages.length).toBeGreaterThanOrEqual(2)

      const firstPositions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: firstBodyOffset
      })
      const secondPositions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: secondBodyOffset
      })
      expect(firstPositions.length).toBeGreaterThan(0)
      expect(secondPositions.length).toBeGreaterThan(0)
      expect(firstPositions[0].pageIndex).toBeLessThan(secondPositions[0].pageIndex)

      const boxes = await client.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: firstBodyStart,
        endOffset: firstBodyEnd
      })
      expect(
        boxes.some(
          (box) =>
            box.pageIndex === firstPositions[0].pageIndex && box.width > 0 && box.height > 0
        )
      ).toBe(true)
      expect(boxes.every((box) => box.pageIndex === firstPositions[0].pageIndex)).toBe(true)
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps cached cetz-plot legend labels with mixed Chinese and English text', async () => {
    const source =
      '#import "@preview/cetz:0.4.2": canvas\n#import "@preview/cetz-plot:0.1.3": plot\n#set page(width: 280pt, height: 200pt, margin: 14pt)\n#canvas({\n  plot.plot(\n    size: (4.5, 2.6),\n    x-min: 0,\n    x-max: 3,\n    y-min: 0,\n    y-max: 9,\n    x-tick-step: 1,\n    y-tick-step: 3,\n    x-label: [中文 X English axis],\n    y-label: [English Y 中文 axis],\n    legend: "north-west",\n    {\n      plot.add(\n        ((0, 0), (1, 1), (2, 4), (3, 9)),\n        style: (stroke: blue + 1pt),\n        mark: "o",\n        label: [中文 Plot English curve],\n      )\n    },\n  )\n})\n'
    const labelStart = source.indexOf('中文 Plot English curve')
    const labelOffset = source.indexOf('English curve')
    const labelEnd = labelStart + '中文 Plot English curve'.length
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
      const pages = await client.compileToSvgPages({ workspace })
      expect(pages.length).toBeGreaterThan(0)

      const positions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: labelOffset
      })
      expect(positions.length).toBeGreaterThan(0)

      const boxes = await client.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: labelStart,
        endOffset: labelEnd
      })
      expect(
        boxes.some(
          (box) => box.pageIndex === positions[0].pageIndex && box.width > 0 && box.height > 0
        )
      ).toBe(true)

      const range = await client.resolveSourceRangeForHit({
        workspace,
        hit: createRenderedHit({
          pageIndex: positions[0].pageIndex,
          pagePoint: caretHitPoint(positions[0]),
          pageSize: { width: 280, height: 200 },
          pageOffset: { x: 0, y: 0 },
          renderGeneration: workspace.renderGeneration,
          sourceRevision: workspace.sourceRevision
        })
      })
      expect(range).not.toBeNull()
      if (!range) {
        return
      }

      expect(range.filePath).toBe(mainFilePath)
      expect(range.start.offset).toBeGreaterThanOrEqual(labelStart)
      expect(range.start.offset).toBeLessThanOrEqual(labelEnd)
      expect(range.end.offset).toBeGreaterThanOrEqual(labelStart)
      expect(range.end.offset).toBeLessThanOrEqual(labelEnd)
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps cached Lilaq legend labels with mixed Chinese and English text', async () => {
    const source =
      '#import "@preview/lilaq:0.6.0" as lq\n#set page(width: 300pt, height: 220pt, margin: 14pt)\n#lq.diagram(\n  width: 7cm,\n  height: 4.2cm,\n  title: [中文 Lilaq English Chart],\n  xlabel: [English X 中文 axis],\n  ylabel: [中文 Y English axis],\n  legend: (position: top),\n  xlim: (0, 3),\n  ylim: (0, 9),\n  lq.plot(\n    (0, 1, 2, 3),\n    (0, 1, 4, 9),\n    mark: "o",\n    color: blue,\n    label: [中文 Lilaq English series],\n  ),\n)\n'
    const labelStart = source.indexOf('中文 Lilaq English series')
    const labelOffset = source.indexOf('English series')
    const labelEnd = labelStart + '中文 Lilaq English series'.length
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
      const pages = await client.compileToSvgPages({ workspace })
      expect(pages.length).toBeGreaterThan(0)

      const positions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: labelOffset
      })
      expect(positions.length).toBeGreaterThan(0)

      const boxes = await client.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: labelStart,
        endOffset: labelEnd
      })
      expect(
        boxes.some(
          (box) => box.pageIndex === positions[0].pageIndex && box.width > 0 && box.height > 0
        )
      ).toBe(true)

      const range = await client.resolveSourceRangeForHit({
        workspace,
        hit: createRenderedHit({
          pageIndex: positions[0].pageIndex,
          pagePoint: caretHitPoint(positions[0]),
          pageSize: { width: 300, height: 220 },
          pageOffset: { x: 0, y: 0 },
          renderGeneration: workspace.renderGeneration,
          sourceRevision: workspace.sourceRevision
        })
      })
      expect(range).not.toBeNull()
      if (!range) {
        return
      }

      expect(range.filePath).toBe(mainFilePath)
      expect(range.start.offset).toBeGreaterThanOrEqual(labelStart)
      expect(range.start.offset).toBeLessThanOrEqual(labelEnd)
      expect(range.end.offset).toBeGreaterThanOrEqual(labelStart)
      expect(range.end.offset).toBeLessThanOrEqual(labelEnd)
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps rendered shape hits to source ranges and shape edge positions through the real sidecar', async () => {
    const source =
      '#set page(width: 200pt, height: 120pt, margin: 20pt)\n#rect(width: 40pt, height: 20pt)\nAfter.\n'
    const rectOffset = source.indexOf('#rect')
    const rectEndOffset = source.indexOf('\nAfter.')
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
      const range = await client.resolveSourceRangeForHit({
        workspace,
        hit: createRenderedHit({
          pageIndex: 0,
          pagePoint: { x: 40, y: 30 },
          pageSize: { width: 200, height: 120 },
          pageOffset: { x: 0, y: 0 },
          renderGeneration: workspace.renderGeneration,
          sourceRevision: workspace.sourceRevision
        })
      })
      expect(range).not.toBeNull()
      if (!range) {
        return
      }
      expect(range).toMatchObject({
        filePath: mainFilePath,
        start: { offset: rectOffset },
        end: { offset: rectEndOffset }
      })
      expect(source.slice(range.start.offset, range.end.offset)).toBe(
        '#rect(width: 40pt, height: 20pt)'
      )

      const startPositions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: rectOffset
      })
      const endPositions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: rectEndOffset
      })
      expect(startPositions).toHaveLength(1)
      expect(endPositions).toHaveLength(1)
      expect(startPositions[0].x).toBeLessThan(endPositions[0].x)
      expect(startPositions[0].height).toBeCloseTo(20)
      expect(endPositions[0].height).toBeCloseTo(20)
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps rendered block math hits to complete equation source ranges through the real sidecar', async () => {
    const source =
      '#set page(margin: 20pt)\nBefore math.\n$ x^2 + y^2 = z^2 $\nAfter math.\n'
    const equationStart = source.indexOf('$ x^2')
    const equationEnd = source.indexOf('\nAfter')
    const clickOffset = source.indexOf('y^2')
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
      const positions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: clickOffset
      })
      expect(positions.length).toBeGreaterThan(0)

      const range = await client.resolveSourceRangeForHit({
        workspace,
        hit: createRenderedHit({
          pageIndex: positions[0].pageIndex,
          pagePoint: caretHitPoint(positions[0]),
          pageSize: { width: 595, height: 842 },
          pageOffset: { x: 0, y: 0 },
          renderGeneration: workspace.renderGeneration,
          sourceRevision: workspace.sourceRevision
        })
      })
      expect(range).not.toBeNull()
      if (!range) {
        return
      }
      expect(range.filePath).toBe(mainFilePath)
      expect(range.start.offset).toBeLessThanOrEqual(equationStart)
      expect(range.end.offset).toBeGreaterThanOrEqual(equationEnd)
      expect(source.slice(range.start.offset, range.end.offset)).toBe(
        source.slice(equationStart, equationEnd)
      )
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps rendered figure body hits to mixed Chinese and English figure source ranges through the real sidecar', async () => {
    const source =
      '#set page(width: 260pt, height: 180pt, margin: 20pt)\n#set text(size: 14pt)\n#figure(\n  rect(width: 60pt, height: 24pt),\n  caption: [Figure caption 图注 mixed 中文 English],\n)\nAfter figure 后续 English.\n'
    const figureStart = source.indexOf('#figure(')
    const figureEnd = source.indexOf('\nAfter figure')
    const rectStart = source.indexOf('rect')
    const rectEnd = source.indexOf(',\n  caption')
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
      const rectStartPositions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: rectStart
      })
      const rectEndPositions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: rectEnd
      })
      expect(rectStartPositions).toHaveLength(1)
      expect(rectEndPositions).toHaveLength(1)
      expect(rectStartPositions[0].kind).toBe('element')
      expect(rectEndPositions[0].kind).toBe('element')

      const range = await client.resolveSourceRangeForHit({
        workspace,
        hit: createRenderedHit({
          pageIndex: rectStartPositions[0].pageIndex,
          pagePoint: {
            x: (rectStartPositions[0].x + rectEndPositions[0].x) / 2,
            y: rectStartPositions[0].y - rectStartPositions[0].height / 2
          },
          pageSize: { width: 260, height: 180 },
          pageOffset: { x: 0, y: 0 },
          renderGeneration: workspace.renderGeneration,
          sourceRevision: workspace.sourceRevision
        })
      })
      expect(range).not.toBeNull()
      if (!range) {
        return
      }
      expect(range.filePath).toBe(mainFilePath)
      expect(range.start.offset).toBe(figureStart)
      expect(range.end.offset).toBe(figureEnd)
      expect(source.slice(range.start.offset, range.end.offset)).toBe(
        '#figure(\n  rect(width: 60pt, height: 24pt),\n  caption: [Figure caption 图注 mixed 中文 English],\n)'
      )

      const figureStartPositions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: figureStart
      })
      const figureEndPositions = await client.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: figureEnd
      })
      expect(figureStartPositions).toHaveLength(1)
      expect(figureEndPositions).toHaveLength(1)
      expect(figureStartPositions[0].x).toBeLessThan(figureEndPositions[0].x)
      expect(figureStartPositions[0].height).toBeGreaterThanOrEqual(24)
      expect(figureEndPositions[0].height).toBeGreaterThanOrEqual(24)
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('maps mixed Chinese and English cross-line source ranges to rendered selection boxes through the real sidecar', async () => {
    const source =
      '#set page(width: 260pt, height: 180pt, margin: 20pt)\n#set text(size: 14pt)\nFirst English line.\n第二行中文 mixed English.\n'
    const selectionStart = source.indexOf('English')
    const selectionEnd = source.indexOf(' English.') + ' English'.length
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
      const boxes = await client.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: selectionStart,
        endOffset: selectionEnd
      })

      expect(boxes.length).toBeGreaterThanOrEqual(2)
      expect(boxes.every((box) => box.pageIndex === 0)).toBe(true)
      expect(boxes.every((box) => box.width > 0 && box.height > 0)).toBe(true)
      expect(boxes.some((box, index) => index > 0 && Math.abs(box.y - boxes[index - 1].y) > 1)).toBe(
        true
      )
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('returns mixed Chinese and English selection ladder ranges through the real sidecar', async () => {
    const source =
      '#set page(width: 260pt, height: 180pt, margin: 20pt)\n#set text(size: 14pt)\n中文段落 English mixed words.\n'
    const selectionStart = source.indexOf('English')
    const selectionEnd = selectionStart + 'English'.length
    const paragraphStart = source.indexOf('中文段落')
    const paragraphEnd = source.indexOf(' words.') + ' words.'.length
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
      const ranges = await client.selectionLadderForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: selectionStart,
        endOffset: selectionEnd
      })
      const paragraphRange = ranges.find(
        (range) => range.start.offset === paragraphStart && range.end.offset === paragraphEnd
      )

      expect(paragraphRange).toBeDefined()
      expect(source.slice(paragraphRange?.start.offset, paragraphRange?.end.offset)).toBe(
        '中文段落 English mixed words.'
      )
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('returns selection ladder ranges from mixed caption text to a bounded figure call', async () => {
    const source =
      '#set page(width: 260pt, height: 180pt, margin: 20pt)\n#figure(\n  rect(width: 40pt, height: 20pt),\n  caption: [图注 English mixed],\n)\nAfter figure.\n'
    const selectionStart = source.indexOf('English')
    const selectionEnd = selectionStart + 'English'.length
    const figureStart = source.indexOf('#figure(')
    const figureEnd = source.indexOf('\nAfter figure.')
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
      const ranges = await client.selectionLadderForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: selectionStart,
        endOffset: selectionEnd
      })
      const figureRange = ranges.find((range) => {
        const candidate = source.slice(range.start.offset, range.end.offset)
        return (
          range.start.offset === figureStart &&
          figureEnd <= range.end.offset &&
          candidate.includes('rect(width: 40pt, height: 20pt)') &&
          candidate.includes('caption: [图注 English mixed]') &&
          !candidate.includes('After figure')
        )
      })

      expect(figureRange).toBeDefined()
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('converts sidecar byte offsets back to JavaScript source offsets', async () => {
    const source = 'English text.\n中文光标。\n'
    const javascriptOffset = source.indexOf('光标')
    const byteOffset = Buffer.byteLength(source.slice(0, javascriptOffset), 'utf8')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source
      }
    })
    const fakeServeScript = `
      const readline = require('node:readline')
      const rl = readline.createInterface({ input: process.stdin })
      rl.on('line', (line) => {
        const request = JSON.parse(line)
        process.stdout.write(JSON.stringify({
          id: request.id,
          result: {
            range: {
              filePath: '${mainFilePath}',
              start: { path: '${mainFilePath}', line: 1, column: 6, offset: ${byteOffset} },
              end: { path: '${mainFilePath}', line: 1, column: 12, offset: ${byteOffset + 6} }
            }
          }
        }) + '\\n')
      })
    `
    const client = createTinymistSidecarClient({
      command: process.execPath,
      args: ['-e', fakeServeScript]
    })

    try {
      await expect(
        client.resolveSourceRangeForHit({
          workspace,
          hit: createRenderedHit({
            pageIndex: 0,
            pagePoint: { x: 10, y: 10 },
            pageSize: { width: 100, height: 100 },
            pageOffset: { x: 0, y: 0 },
            renderGeneration: workspace.renderGeneration,
            sourceRevision: workspace.sourceRevision
          })
        })
      ).resolves.toMatchObject({
        start: { offset: javascriptOffset, column: 2 },
        end: { offset: javascriptOffset + '光标'.length, column: 4 }
      })
    } finally {
      client.dispose()
    }
  })

  test('reuses one long-lived sidecar process for follow-up workspace updates', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: 'One page.'
      }
    })
    const updatedWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: 'First page.\n#pagebreak()\nSecond page.'
      }
    })
    const fakeServeScript = `
      const readline = require('node:readline')
      let requestCount = 0
      const rl = readline.createInterface({ input: process.stdin })
      rl.on('line', (line) => {
        const request = JSON.parse(line)
        requestCount += 1
        const pages = Array.from({ length: requestCount }, (_, pageIndex) => ({
          pageIndex,
          pageSize: { width: 10, height: 20 },
          svg: '<svg></svg>'
        }))
        process.stdout.write(JSON.stringify({ id: request.id, result: { pages } }) + '\\n')
      })
    `
    const client = createTinymistSidecarClient({
      command: process.execPath,
      args: ['-e', fakeServeScript]
    })

    try {
      await expect(client.compileToSvgPages({ workspace })).resolves.toHaveLength(1)
      await expect(client.compileToSvgPages({ workspace: updatedWorkspace })).resolves.toHaveLength(2)
    } finally {
      client.dispose()
    }
  })

  test('rejects when the sidecar returns invalid JSON', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: 'Hello.'
      }
    })
    const provider = createTinymistSidecarProvider({
      command: process.execPath,
      args: [
        '-e',
        'process.stdin.resume(); process.stdin.on("end", () => process.stdout.write("not-json"))'
      ],
      workspace
    })

    await expect(
      rejectWithin(
        Promise.resolve(
          provider.resolveSourceRangeForHit(
            createRenderedHit({
              pageIndex: 0,
              pagePoint: { x: 1, y: 1 },
              pageSize: { width: 10, height: 10 },
              pageOffset: { x: 0, y: 0 },
              renderGeneration: workspace.renderGeneration,
              sourceRevision: workspace.sourceRevision
            })
          )
        ),
        500
      )
    ).rejects.toThrow(/invalid JSON/)
  })
})

function rejectWithin<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('timed out waiting for sidecar rejection'))
    }, timeoutMs)

    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}
