import { describe, expect, test } from 'vitest'

import {
  createRenderedHit,
  createWorkspaceState,
  resolveSourceRangeForHit,
  type SourceCommandPlan
} from '../index'
import {
  createTinymistSidecarClient,
  createTinymistSidecarProvider
} from './tinymist-sidecar-provider'

const repoRootPath = decodeURIComponent(new URL('../../../../', import.meta.url).pathname)
const mainFilePath = '/workspace/main.typ'
const greenSvgBase64 =
  'PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMCIgaGVpZ2h0PSIxMCI+PHJlY3Qgd2lkdGg9IjEwIiBoZWlnaHQ9IjEwIiBmaWxsPSIjMDBmZjAwIi8+PC9zdmc+'
const caretHitPoint = (position: { x: number; y: number; height: number }): { x: number; y: number } => ({
  x: position.x,
  y: position.y - position.height / 2
})

describe('Tinymist sidecar provider', () => {
  test('inspects and replaces a compiled table with UTF-16 editor offsets', async () => {
    const source = '😀\n#table(columns: 2, [A], [B])\n'
    const tableOffset = source.indexOf('#table')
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
      const inspection = await client.inspectTable({
        workspace,
        filePath: mainFilePath,
        startOffset: tableOffset + 2,
        endOffset: tableOffset + 2
      })
      expect(inspection).toMatchObject({
        existing: true,
        editable: true,
        model: { columns: 2, rows: [['A', 'B']], headerRows: 0, preset: 'plain' }
      })
      expect(inspection.range?.start.offset).toBe(tableOffset)

      const plan = await client.prepareTableEdit({
        workspace,
        filePath: mainFilePath,
        startOffset: tableOffset + 2,
        endOffset: tableOffset + 2,
        model: {
          columns: 2,
          rows: [['Changed', 'B']],
          headerRows: 0,
          preset: 'striped'
        }
      })
      expect(plan.replaceStartOffset).toBe(tableOffset)
      expect(plan.replaceEndOffset).toBe(source.indexOf('\n', tableOffset))
      expect(plan.replacement).toContain('[Changed]')
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('inspects and replaces an AST-confirmed Mermaid raw block with UTF-16 offsets', async () => {
    const source = '😀\n#show raw.where(lang: "mermaid"): it => rect[Diagram]\n```mermaid\nflowchart TD\n  A --> B\n```\n'
    const rawOffset = source.indexOf('```mermaid')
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
      const inspection = await client.inspectMermaid({
        workspace,
        filePath: mainFilePath,
        startOffset: rawOffset + 5,
        endOffset: rawOffset + 5
      })
      expect(inspection).toMatchObject({
        existing: true,
        model: { source: 'flowchart TD\n  A --> B' }
      })
      expect(inspection.range?.start.offset).toBe(rawOffset)

      const plan = await client.prepareMermaidEdit({
        workspace,
        filePath: mainFilePath,
        startOffset: rawOffset + 5,
        endOffset: rawOffset + 5,
        model: { source: 'sequenceDiagram\n  A->>B: Hello' }
      })
      expect(plan.replaceStartOffset).toBe(rawOffset)
      expect(plan.replacement).toBe(
        '```mermaid\nsequenceDiagram\n  A->>B: Hello\n```'
      )
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('prepares visual formula source through the selected conversion mode', async () => {
    const source = '😀'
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
      const mitex = await client.prepareMathInsertion({
        workspace,
        filePath: mainFilePath,
        startOffset: source.length,
        endOffset: source.length,
        latex: 'E = mc^2',
        placement: 'inline',
        mathConversionMode: 'mitex'
      })
      expect(mitex.replacement).toContain('@preview/mitex:0.2.7')
      expect(mitex.replacement).toContain('mi(`E = mc^2`)')

      const native = await client.prepareMathInsertion({
        workspace,
        filePath: mainFilePath,
        startOffset: source.length,
        endOffset: source.length,
        latex: '\\frac{a}{b}',
        placement: 'display',
        mathConversionMode: 'native-typst'
      })
      expect(native.replacement).toBe('$ a/b $')
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('prepares a cheq checklist at UTF-16 editor offsets', async () => {
    const source = '😀\nAfter'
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
      const plan = await client.prepareChecklistInsertion({
        workspace,
        filePath: mainFilePath,
        startOffset: 3,
        endOffset: 3,
        model: {
          items: [{ status: 'inProgress', text: 'Build' }],
          light: false
        }
      })
      expect(plan.replacement).toContain('@preview/cheq:0.3.0')
      expect(plan.replacement).toContain('- [/] #text("Build")')
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('prepares content import candidates through the real parser boundary', async () => {
    const source = 'Before '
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
      const plan = await client.prepareContentPaste({
        workspace,
        filePath: mainFilePath,
        startOffset: source.length,
        endOffset: source.length,
        text: '# Heading\n\n**Bold**'
      })
      expect(plan.detectedFormat).toBe('markdown')
      expect(plan.plainSource).toContain('\\# Heading')
      expect(plan.markdownSource).toContain('Heading')
      expect(plan.typstSource).toBe('# Heading\n\n**Bold**')

      const texPlan = await client.prepareContentPaste({
        workspace,
        filePath: mainFilePath,
        startOffset: source.length,
        endOffset: source.length,
        text: '\\documentclass{article}\n\\begin{document}\\section{Intro}Text\\end{document}'
      })
      expect(texPlan.detectedFormat).toBe('tex')
      expect(texPlan.texSource).toContain('== Intro')
    } finally {
      client.dispose()
    }
  }, 60_000)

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

      const progressiveSource = '😀\\*text\\*'
      const progressiveStart = '😀'.length
      const progressiveWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: progressiveSource }
      })
      await expect(client.prepareSourceEdit({
        workspace: progressiveWorkspace,
        filePath: mainFilePath,
        startOffset: progressiveStart,
        endOffset: progressiveSource.length,
        replacement: '*text*',
        documentInput: { kind: 'strong', typedText: '*text*' }
      })).resolves.toEqual({
        replacement: '*text*',
        selectionOffset: '*text*'.length,
        documentInputState: 'complete'
      })
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('prepares AST-backed source commands without compiling and preserves UTF-16 offsets', async () => {
    const source = '#underline[😀中文]'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '' }
    })
    const client = createTinymistSidecarClient({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      await expect(client.prepareSourceCommand({
        workspace,
        source,
        startOffset: 0,
        endOffset: source.length,
        command: 'toggleUnderline'
      })).resolves.toEqual({
        edits: [{ startOffset: 0, endOffset: source.length, replacement: '😀中文' }],
        selectionStartOffset: 0,
        selectionEndOffset: '😀中文'.length
      })
      await expect(client.prepareSourceCommand({
        workspace,
        source: '- \n无序列表项',
        startOffset: '- \n'.length,
        endOffset: '- \n'.length,
        command: 'continueList'
      })).resolves.toEqual({
        edits: [{
          startOffset: '- \n'.length,
          endOffset: '- \n'.length,
          replacement: '- '
        }],
        selectionStartOffset: '- \n- '.length,
        selectionEndOffset: '- \n- '.length
      })
      await expect(client.prepareSourceCommand({
        workspace,
        source: '  - \n',
        startOffset: '  - \n'.length,
        endOffset: '  - \n'.length,
        command: 'continueList'
      })).resolves.toEqual({
        edits: [{ startOffset: 0, endOffset: '  - \n'.length, replacement: '- ' }],
        selectionStartOffset: 2,
        selectionEndOffset: 2
      })
      const ordered = '1. first\n2. second\n3. third'
      const second = ordered.indexOf('second')
      const indent = await client.prepareSourceCommand({
        workspace,
        source: ordered,
        startOffset: second,
        endOffset: second,
        command: 'indentList'
      })
      expect(indent).not.toBeNull()
      expect(applySourceCommandPlan(ordered, indent as SourceCommandPlan)).toBe(
        '1. first\n  1. second\n2. third'
      )
      const code = '#let x = "😀"\n#show: x'
      const codeCaret = code.indexOf('show')
      const indentCode = await client.prepareSourceCommand({
        workspace,
        source: code,
        startOffset: codeCaret,
        endOffset: codeCaret,
        command: 'indentLines'
      })
      expect(indentCode).not.toBeNull()
      expect(applySourceCommandPlan(code, indentCode as SourceCommandPlan)).toBe(
        '#let x = "😀"\n  #show: x'
      )
      expect(indentCode?.selectionStartOffset).toBe(codeCaret + 2)
      const selectedLineStart = ordered.indexOf('2.')
      const selectedLineEnd = ordered.indexOf('\n', selectedLineStart)
      const selectedLineIndent = await client.prepareSourceCommand({
        workspace,
        source: ordered,
        startOffset: selectedLineStart,
        endOffset: selectedLineEnd,
        command: 'indentLines'
      })
      expect(selectedLineIndent).not.toBeNull()
      expect(applySourceCommandPlan(ordered, selectedLineIndent as SourceCommandPlan)).toBe(
        '1. first\n  1. second\n2. third'
      )
      await expect(client.prepareSourceCommand({
        workspace,
        source: '- ',
        startOffset: 2,
        endOffset: 2,
        command: 'indentList'
      })).resolves.toEqual({
        edits: [{ startOffset: 0, endOffset: 0, replacement: '  ' }],
        selectionStartOffset: 4,
        selectionEndOffset: 4
      })
      await expect(client.prepareSourceCommand({
        workspace,
        source: '  - ',
        startOffset: 4,
        endOffset: 4,
        command: 'outdentList'
      })).resolves.toEqual({
        edits: [{ startOffset: 0, endOffset: 2, replacement: '' }],
        selectionStartOffset: 2,
        selectionEndOffset: 2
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

  test('encodes editable non-Typst text as sidecar resources and updates them', async () => {
    const textPath = '/workspace/data.txt'
    const csvPath = '/workspace/items.csv'
    const source =
      '#set page(width: 240pt, height: 120pt, margin: 10pt)\n#let note = read("data.txt")\n#let rows = csv("items.csv", row-type: dictionary)\n#note\n#rows.at(0).Name: #rows.at(0).Value\n#if rows.len() > 1 [#pagebreak() #rows.at(1).Name: #rows.at(1).Value]\n'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source,
        [textPath]: '数据文件 English first.',
        [csvPath]: 'Name,Value\n中文键,English value\n'
      }
    })
    const updatedWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source,
        [textPath]: '数据文件 English updated.',
        [csvPath]: 'Name,Value\n中文键,English value\n第二键,English updated value\n'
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
})

function applySourceCommandPlan(source: string, plan: SourceCommandPlan): string {
  let output = source
  for (const edit of [...plan.edits].sort((left, right) => right.startOffset - left.startOffset)) {
    output = output.slice(0, edit.startOffset) + edit.replacement + output.slice(edit.endOffset)
  }
  return output
}
