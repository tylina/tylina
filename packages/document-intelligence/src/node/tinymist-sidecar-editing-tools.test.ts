import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import { createWorkspaceState, type SourceCommandPlan } from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar editing tools', () => {
  test('inspects a package-defined JACoW table through compiled semantics', async () => {
    const source = `#import "@preview/accelerated-jacow:0.14.1": jacow-table
#import "@preview/unify:0.8.1": qty

#figure(
  jacow-table("lcrl",
    [No.], [$x$ / mm], [$y$], [Note],
    [1], [0.32], qty(70, "cm"), [Small],
    [2], [2.5], qty(3, "dm"), [Medium],
    [3], [18], qty(1.5, "m"), [*Large*],
  ),
  caption: [Dimensions],
) <table:xydata>
`
    const tableOffset = source.indexOf('jacow-table("')
    const selectedCellOffset = source.indexOf('[2.5]') + 1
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
        startOffset: selectedCellOffset,
        endOffset: selectedCellOffset + 3
      })
      expect(inspection).toMatchObject({
        existing: true,
        editable: true,
        model: {
          columns: 4,
          rows: [
            ['No.', '$x$ / mm', '$y$', 'Note'],
            ['1', '0.32', 'qty(70, "cm")', 'Small'],
            ['2', '2.5', 'qty(3, "dm")', 'Medium'],
            ['3', '18', 'qty(1.5, "m")', '*Large*']
          ]
        }
      })
      expect(inspection.range?.start.offset).toBe(tableOffset)
      expect(inspection.structureEditable).toBe(true)
      expect(inspection.model.columnTrackOrigins).toEqual([0, 1, 2, 3])

      const editedRows = inspection.model.rows.map((row) => [...row])
      editedRows[0]![0] = 'No. / $x$ / mm'
      editedRows[0]![1] = ''
      editedRows[3]![3] = '*Larger*'
      for (const row of editedRows) row.push('')
      editedRows.push(['4', '24', 'qty(2, "m")', 'Extra large', ''])
      const editedCellOrigins = inspection.model.cellSourceOrigins?.map((row) => [
        ...row,
        null
      ]) ?? []
      const editedCellModes = inspection.model.cellModes?.map((row) => [
        ...row,
        'markup' as const
      ]) ?? []
      editedCellOrigins[0]![0] = null
      editedCellOrigins[0]![1] = null
      editedCellOrigins[3]![3] = null
      editedCellOrigins.push([null, null, null, null, null])
      editedCellModes[0]![0] = 'markup'
      editedCellModes[0]![1] = 'markup'
      editedCellModes[3]![3] = 'markup'
      editedCellModes.push(['markup', 'markup', 'script', 'markup', 'markup'])
      const plan = await client.prepareTableEdit({
        workspace,
        filePath: mainFilePath,
        startOffset: selectedCellOffset,
        endOffset: selectedCellOffset + 3,
        model: {
          ...inspection.model,
          columns: 5,
          columnTrackOrigins: [0, 1, 2, 3, null],
          cellSourceOrigins: editedCellOrigins,
          cellModes: editedCellModes,
          rows: editedRows,
          spans: [{ row: 0, column: 0, rowspan: 1, colspan: 2 }]
        }
      })
      expect(plan.replacement).toContain('jacow-table("lcrll"')
      expect(plan.replacement).toContain(
        'table.cell(colspan: 2)[No. / $x$ / mm]'
      )
      expect(plan.replacement).toContain('[*Larger*]')
      expect(plan.replacement).toContain('[Extra large]')
      expect(plan.replacement).not.toContain('#table(')
      const editedSource =
        source.slice(0, plan.replaceStartOffset ?? source.length) +
        plan.replacement +
        source.slice(plan.replaceEndOffset ?? source.length)
      const editedWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: editedSource }
      })
      expect(await client.compileToSvgPages({ workspace: editedWorkspace }))
        .not.toHaveLength(0)
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('inspects and rewrites a compiled link through stable source ranges', async () => {
    const source = '😀\n#link("https://example.com")[\\ github.com\\/aburousan\\/hilbert\\-editor]\n'
    const linkOffset = source.indexOf('#link')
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
      const inspection = await client.inspectLink({
        workspace,
        filePath: mainFilePath,
        startOffset: linkOffset,
        endOffset: linkOffset
      })
      expect(inspection).toEqual({
        model: {
          destinationKind: 'url',
          destination: 'https://example.com',
          title: '\\ github.com\\/aburousan\\/hilbert\\-editor'
        },
        range: expect.objectContaining({
          filePath: mainFilePath,
          start: expect.objectContaining({ offset: linkOffset })
        })
      })

      const plan = await client.prepareLinkEdit({
        workspace,
        filePath: mainFilePath,
        startOffset: linkOffset,
        endOffset: linkOffset,
        model: {
          destinationKind: 'url',
          destination: 'https://typst.app/docs',
          title: 'Typst _docs_'
        }
      })
      expect(plan).toMatchObject({
        replaceStartOffset: linkOffset,
        replacement: '#link("https://typst.app/docs")[Typst _docs_]'
      })
      expect(plan.replaceEndOffset).toBe(source.indexOf('\n', linkOffset))
    } finally {
      client.dispose()
    }
  }, 60_000)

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
        structureEditable: true,
        model: {
          columns: 2,
          rows: [['A', 'B']],
          columnTrackOrigins: [0, 1],
          headerRows: 0,
          preset: 'custom'
        },
        clipboardText: 'A\tB'
      })
      expect(inspection.range?.start.offset).toBe(tableOffset)

      const selectionRanges = await client.selectionLadderForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: source.indexOf('[A]') + 1,
        endOffset: source.indexOf('[A]') + 1
      })
      expect(selectionRanges).toContainEqual(expect.objectContaining({
        filePath: mainFilePath,
        start: expect.objectContaining({ offset: tableOffset }),
        end: expect.objectContaining({ offset: source.indexOf('\n', tableOffset) }),
        selectAllScope: 'structure',
        clipboardText: 'A\tB'
      }))

      const copyCandidate = await client.standaloneCopyCandidateForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: source.indexOf('A'),
        endOffset: source.indexOf('B') + 1
      })
      expect(copyCandidate).toMatchObject({
        filePath: mainFilePath,
        start: { offset: tableOffset },
        end: { offset: source.indexOf('\n', tableOffset) },
        clipboardText: 'A\tB'
      })

      const quoteSource = '== 随手记\n\n#quote(block: true)[\n  好的内容\n]\n\nAfter\n'
      const quoteWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: quoteSource }
      })
      const quoteSelectionEnd = quoteSource.indexOf('好的内') + '好的内'.length
      const quoteCandidate = await client.standaloneCopyCandidateForSourceRange({
        workspace: quoteWorkspace,
        filePath: mainFilePath,
        startOffset: quoteSource.indexOf('== 随手记'),
        endOffset: quoteSelectionEnd
      })
      expect(quoteCandidate).toMatchObject({
        filePath: mainFilePath,
        start: { offset: quoteSource.indexOf('== 随手记') },
        end: { offset: quoteSource.indexOf('\n]\n\nAfter') + 2 }
      })
      expect(quoteSource.slice(
        quoteCandidate?.start.offset,
        quoteCandidate?.end.offset
      )).toBe('== 随手记\n\n#quote(block: true)[\n  好的内容\n]')

      const plan = await client.prepareTableEdit({
        workspace,
        filePath: mainFilePath,
        startOffset: tableOffset + 2,
        endOffset: tableOffset + 2,
        model: {
          columns: 2,
          rows: [['Changed', 'B']],
          headerRows: 0,
          preset: 'striped',
          figure: false,
          caption: 'Table caption'
        }
      })
      expect(plan.replaceStartOffset).toBe(tableOffset)
      expect(plan.replaceEndOffset).toBe(source.indexOf('\n', tableOffset))
      expect(plan.replacement).toContain('[Changed]')

      const mergedSource = '#table(columns: 3, table.cell(colspan: 2)[Wide], [Right], [A], [B], [C])'
      const mergedWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: mergedSource }
      })
      const mergedInspection = await client.inspectTable({
        workspace: mergedWorkspace,
        filePath: mainFilePath,
        startOffset: 2,
        endOffset: 2
      })
      expect(mergedInspection).toMatchObject({
        existing: true,
        editable: true,
        model: {
          columns: 3,
          rows: [['Wide', '', 'Right'], ['A', 'B', 'C']],
          spans: [{ row: 0, column: 0, rowspan: 1, colspan: 2 }]
        }
      })
      const mergedPlan = await client.prepareTableEdit({
        workspace: mergedWorkspace,
        filePath: mainFilePath,
        startOffset: 2,
        endOffset: 2,
        model: {
          ...mergedInspection.model,
          rows: [['Updated', '', 'Right'], ['A', 'B', 'C']]
        }
      })
      expect(mergedPlan.replacement).toContain('table.cell(colspan: 2)[Updated]')

      const figureSource = '#figure(\n  table(columns: 2, [A], [B]),\n  placement: top,\n  caption: [Original],\n) <results>'
      const figureWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: figureSource }
      })
      const captionOffset = figureSource.indexOf('Original')
      const figureInspection = await client.inspectTable({
        workspace: figureWorkspace,
        filePath: mainFilePath,
        startOffset: captionOffset,
        endOffset: captionOffset
      })
      expect(figureInspection).toMatchObject({
        existing: true,
        editable: true,
        structureEditable: true,
        captionEditable: true,
        model: {
          columns: 2,
          rows: [['A', 'B']],
          figure: true,
          caption: 'Original'
        }
      })
      const figurePlan = await client.prepareTableEdit({
        workspace: figureWorkspace,
        filePath: mainFilePath,
        startOffset: captionOffset,
        endOffset: captionOffset,
        model: {
          ...figureInspection.model,
          rows: [['Changed', 'B']],
          caption: 'Updated'
        }
      })
      expect(figurePlan.replacement).toContain('placement: top')
      expect(figurePlan.replacement).toContain('caption: [Updated]')
      expect(figurePlan.replacement).toContain('[Changed]')
      expect(figureSource.slice(figurePlan.replaceEndOffset)).toBe(' <results>')

      const customSource = `#table(
  columns: (2fr, 1fr),
  align: (left, center),
  inset: 7pt,
  stroke: rgb("#e5e7eb"),
  fill: (_, y) => if y == 0 { rgb("#eef2ff") },
  [*阶段*], [*状态*],
  [内容编写], [进行中],
)`
      const customWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: customSource }
      })
      const customInspection = await client.inspectTable({
        workspace: customWorkspace,
        filePath: mainFilePath,
        startOffset: customSource.indexOf('进行中'),
        endOffset: customSource.indexOf('进行中')
      })
      expect(customInspection).toMatchObject({
        existing: true,
        editable: true,
        model: {
          preset: 'custom',
          rows: [['*阶段*', '*状态*'], ['内容编写', '进行中']],
          columnTrackOrigins: [0, 1]
        }
      })
      const customPlan = await client.prepareTableEdit({
        workspace: customWorkspace,
        filePath: mainFilePath,
        startOffset: customSource.indexOf('进行中'),
        endOffset: customSource.indexOf('进行中'),
        model: {
          ...customInspection.model,
          rows: [['*阶段*', '*状态*'], ['内容编写', '已完成']]
        }
      })
      expect(customPlan.replacement).toBe(
        customSource.replace('[进行中]', '[已完成]')
      )
      const expandedPlan = await client.prepareTableEdit({
        workspace: customWorkspace,
        filePath: mainFilePath,
        startOffset: customSource.indexOf('进行中'),
        endOffset: customSource.indexOf('进行中'),
        model: {
          ...customInspection.model,
          columns: 4,
          rows: [
            ['*阶段*', '*状态*', '负责人', '备注'],
            ['内容编写', '已完成', '甲', '校对']
          ],
          columnTrackOrigins: [0, 1, null, null],
          cellModes: [
            ['markup', 'markup', 'markup', 'markup'],
            ['markup', 'markup', 'markup', 'markup']
          ],
          cellSourceOrigins: [
            [0, 1, null, null],
            [2, 3, null, null]
          ]
        }
      })
      expect(expandedPlan.replacement).toContain(
        'columns: (2fr, 1fr, auto, auto)'
      )
      expect(expandedPlan.replacement).toContain('[负责人]')

      const wrappedSource = `#let project-table(..args) = table(fill: red, ..args)

#figure(
  project-table(columns: 2, [A], [B], [C], [D]),
  caption: [Wrapped table],
)`
      const wrappedWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: wrappedSource }
      })
      const wrappedInspection = await client.inspectTable({
        workspace: wrappedWorkspace,
        filePath: mainFilePath,
        startOffset: wrappedSource.indexOf('[D]') + 1,
        endOffset: wrappedSource.indexOf('[D]') + 1
      })
      expect(wrappedInspection).toMatchObject({
        existing: true,
        editable: true,
        structureEditable: true,
        captionEditable: true,
        model: {
          columns: 2,
          rows: [['A', 'B'], ['C', 'D']],
          preset: 'custom',
          figure: true,
          caption: 'Wrapped table'
        }
      })
      const wrappedPlan = await client.prepareTableEdit({
        workspace: wrappedWorkspace,
        filePath: mainFilePath,
        startOffset: wrappedSource.indexOf('[D]') + 1,
        endOffset: wrappedSource.indexOf('[D]') + 1,
        model: {
          ...wrappedInspection.model,
          columns: 3,
          columnTrackOrigins: [0, 1, null],
          cellModes: [
            ['markup', 'markup', 'markup'],
            ['markup', 'markup', 'markup']
          ],
          cellSourceOrigins: [
            [0, 1, null],
            [2, 3, null]
          ],
          rows: [['A', 'B', 'E'], ['C', 'D', 'F']],
          caption: 'Updated wrapped table'
        }
      })
      expect(wrappedPlan.replacement).toContain(
        'project-table(columns: 3'
      )
      expect(wrappedPlan.replacement).toContain('[F]')
      expect(wrappedPlan.replacement).toContain(
        'caption: [Updated wrapped table]'
      )
      expect(wrappedSource.slice(0, wrappedPlan.replaceStartOffset)).toContain(
        '#let project-table(..args) = table(fill: red, ..args)'
      )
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

      for (const marker of ['-', '+']) {
        const markerWorkspace = createWorkspaceState({
          rootPath: '/workspace',
          mainFilePath,
          files: { [mainFilePath]: `${marker}\n` }
        })
        await expect(client.prepareSourceEdit({
          workspace: markerWorkspace,
          filePath: mainFilePath,
          startOffset: 0,
          endOffset: 1,
          replacement: marker
        })).resolves.toEqual({
          replacement: `${marker} `,
          selectionOffset: 2,
          replaceStartOffset: 0,
          replaceEndOffset: 1
        })
      }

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
      const colorSource = '😀中文'
      const colorReplacement = '#text(fill: rgb("#d73a49"))[中文]'
      await expect(client.prepareSourceCommand({
        workspace,
        source: colorSource,
        startOffset: '😀'.length,
        endOffset: colorSource.length,
        command: 'setTextColor',
        value: 'D73A49'
      })).resolves.toEqual({
        edits: [{
          startOffset: '😀'.length,
          endOffset: colorSource.length,
          replacement: colorReplacement
        }],
        selectionStartOffset: '😀'.length,
        selectionEndOffset: '😀'.length + colorReplacement.length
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
      const taskSource = '  - [x] 完成\n  '
      const taskLineEnd = '  - [x] 完成\n'.length
      await expect(client.prepareSourceCommand({
        workspace,
        source: taskSource,
        startOffset: taskSource.length,
        endOffset: taskSource.length,
        command: 'continueList'
      })).resolves.toEqual({
        edits: [{
          startOffset: taskLineEnd,
          endOffset: taskSource.length,
          replacement: '  - [ ] '
        }],
        selectionStartOffset: taskLineEnd + '  - [ ] '.length,
        selectionEndOffset: taskLineEnd + '  - [ ] '.length
      })
      await expect(client.prepareSourceCommand({
        workspace,
        source: '  - \n',
        startOffset: '  - \n'.length,
        endOffset: '  - \n'.length,
        command: 'continueList'
      })).resolves.toEqual({
        edits: [{ startOffset: 0, endOffset: '  - \n'.length, replacement: '\n  ' }],
        selectionStartOffset: '\n  '.length,
        selectionEndOffset: '\n  '.length
      })
      const paragraphListSource = '- item\n\n'
      const paragraphListStart = '- item'.length
      await expect(client.prepareSourceCommand({
        workspace,
        source: paragraphListSource,
        startOffset: paragraphListStart,
        endOffset: paragraphListStart + 2,
        command: 'continueList'
      })).resolves.toEqual({
        edits: [{
          startOffset: paragraphListStart,
          endOffset: paragraphListStart + 2,
          replacement: '\n- '
        }],
        selectionStartOffset: '- item\n- '.length,
        selectionEndOffset: '- item\n- '.length
      })
      const rawSource = '#box[\n  ```typ\n    let value = 1\n\n\n  ```\n]\n'
      const rawEnterStart = rawSource.indexOf('\n\n\n')
      await expect(client.prepareSourceCommand({
        workspace,
        source: rawSource,
        startOffset: rawEnterStart,
        endOffset: rawEnterStart + 2,
        command: 'continueList'
      })).resolves.toEqual({
        edits: [{
          startOffset: rawEnterStart,
          endOffset: rawEnterStart + 2,
          replacement: '\n    '
        }],
        selectionStartOffset: rawEnterStart + '\n    '.length,
        selectionEndOffset: rawEnterStart + '\n    '.length
      })
      const paragraphTermSource = '/ term: description\n\n'
      const paragraphTermStart = '/ term: description'.length
      await expect(client.prepareSourceCommand({
        workspace,
        source: paragraphTermSource,
        startOffset: paragraphTermStart,
        endOffset: paragraphTermStart + 2,
        command: 'continueList'
      })).resolves.toEqual({
        edits: [{
          startOffset: paragraphTermStart,
          endOffset: paragraphTermStart + 2,
          replacement: '\n/ :'
        }],
        selectionStartOffset: '/ term: description\n/ '.length,
        selectionEndOffset: '/ term: description\n/ '.length
      })
      const blankParagraphSource = '- item\n\n\n\n'
      const blankParagraphStart = '- item\n\n'.length
      await expect(client.prepareSourceCommand({
        workspace,
        source: blankParagraphSource,
        startOffset: blankParagraphStart,
        endOffset: blankParagraphStart + 2,
        command: 'continueList'
      })).resolves.toBeNull()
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

})

function applySourceCommandPlan(source: string, plan: SourceCommandPlan): string {
  let output = source
  for (const edit of [...plan.edits].sort((left, right) => right.startOffset - left.startOffset)) {
    output = output.slice(0, edit.startOffset) + edit.replacement + output.slice(edit.endOffset)
  }
  return output
}
