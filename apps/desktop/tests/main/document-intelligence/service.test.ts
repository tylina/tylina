import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, test, vi } from 'vitest'

import { createRenderedHit, createWorkspaceState } from '@tylina/document-intelligence'

import { DOCUMENT_INTELLIGENCE_CHANNELS } from '../../../src/shared/document-intelligence'
import {
  createDefaultSidecarProcessOptions,
  createDocumentIntelligenceService,
  registerDocumentIntelligenceIpc
} from '../../../src/main/document-intelligence/service'

const repoRootPath = fileURLToPath(new URL('../../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'
const caretHitPoint = (position: { x: number; y: number; height: number }): { x: number; y: number } => ({
  x: position.x,
  y: position.y - position.height / 2
})

describe('desktop document intelligence service', () => {
  test('uses an optimized Rust sidecar by default for dev', () => {
    const options = createDefaultSidecarProcessOptions(repoRootPath, {})

    expect(options).toEqual({
      command: 'cargo',
      args: ['run', '--quiet', '--release', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })
  })

  test('can opt into the Rust debug sidecar for debugging', () => {
    const options = createDefaultSidecarProcessOptions(repoRootPath, {
      TYLINA_TINYMIST_PROFILE: 'debug'
    })

    expect(options).toEqual({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })
  })

  test('can use an explicit sidecar binary', () => {
    const options = createDefaultSidecarProcessOptions(repoRootPath, {
      TYLINA_TINYMIST_SIDECAR: '/tmp/tylina-tinymist'
    })

    expect(options).toEqual({
      command: '/tmp/tylina-tinymist',
      args: ['--serve'],
      cwd: repoRootPath
    })
  })

  test('uses the sidecar bundled in packaged resources', () => {
    const rootPath = mkdtempSync(join(tmpdir(), 'tylina-sidecar-runtime-'))
    const resourcesPath = join(rootPath, 'resources')
    const executable = process.platform === 'win32'
      ? 'tylina-tinymist.exe'
      : 'tylina-tinymist'
    const binaryPath = join(resourcesPath, 'runtime', executable)
    mkdirSync(join(resourcesPath, 'runtime'), { recursive: true })
    writeFileSync(join(rootPath, 'Cargo.toml'), '[workspace]\n')
    writeFileSync(binaryPath, '')

    expect(
      createDefaultSidecarProcessOptions(rootPath, {}, { resourcesPath })
    ).toEqual({
      command: binaryPath,
      args: ['--serve'],
      cwd: rootPath
    })
  })

  test('does not queue source edit planning behind a provider query', async () => {
    const fixtureRoot = mkdtempSync(join(tmpdir(), 'tylina-sidecar-priority-'))
    const sidecarPath = join(fixtureRoot, 'serial-sidecar.mjs')
    writeFileSync(
      sidecarPath,
      [
        "import { createInterface } from 'node:readline'",
        "const lines = createInterface({ input: process.stdin })",
        'for await (const line of lines) {',
        '  const request = JSON.parse(line)',
        "  if (request.query.kind === 'validateWorkspace') {",
        '    await new Promise((resolve) => setTimeout(resolve, 900))',
        '  }',
        "  const result = request.query.kind === 'prepareSourceEdit'",
        "    ? { sourceEditPlan: { replacement: request.query.replacement } }",
        '    : { workspaceValidation: { valid: true } }',
        '  process.stdout.write(JSON.stringify({ id: request.id, result }) + "\\n")',
        '}'
      ].join('\n')
    )
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: 'A' }
    })
    const service = createDocumentIntelligenceService({
      command: process.execPath,
      args: [sidecarPath]
    })

    try {
      const providerQuery = service.validateWorkspace({ workspace })
      await new Promise((resolve) => setTimeout(resolve, 50))
      const sourceEdit = service.prepareSourceEdit({
        workspace,
        filePath: mainFilePath,
        startOffset: 1,
        endOffset: 1,
        replacement: '#sym.alpha'
      })

      await expect(
        Promise.race([
          providerQuery.then(() => 'provider'),
          sourceEdit.then(() => 'source-edit')
        ])
      ).resolves.toBe('source-edit')
      await expect(sourceEdit).resolves.toEqual({ replacement: '#sym.alpha' })
      await expect(providerQuery).resolves.toEqual({ valid: true })
    } finally {
      service.dispose?.()
    }
  })

  test('registers IPC handlers without exposing the sidecar to renderer code', async () => {
    const range = {
      filePath: mainFilePath,
      start: { path: mainFilePath, line: 0, column: 0, offset: 0 },
      end: { path: mainFilePath, line: 0, column: 5, offset: 5 }
    }
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: 'Hello.' }
    })
    const hit = createRenderedHit({
      pageIndex: 0,
      pagePoint: { x: 1, y: 1 },
      pageSize: { width: 10, height: 10 },
      pageOffset: { x: 0, y: 0 },
      renderGeneration: workspace.renderGeneration,
      sourceRevision: workspace.sourceRevision
    })
    const documentNode = {
      id: 'root:0:heading',
      sourceRevision: workspace.sourceRevision,
      moveScope: 'root',
      kind: 'heading' as const,
      preview: '= Hello',
      range,
      movable: true,
      duplicable: true,
      insertableBelow: true,
      children: []
    }
    const documentNodeMovePlan = {
      edits: [{ startOffset: 0, endOffset: 6, replacement: 'Hello.' }],
      selectionStartOffset: 0,
      selectionEndOffset: 6
    }
    const documentReuseItem = {
      id: 'reuse:1:19:/workspace/main.typ:0-6',
      sourceRevision: workspace.sourceRevision,
      callee: 'choices',
      summary: '1 · 2',
      range,
      occurrenceCount: 1
    }
    const service = {
      validateWorkspace: vi.fn(async () => ({ valid: true })),
      compileToSvgPages: vi.fn(),
      renderPageSummary: vi.fn(),
      renderPngPage: vi.fn(),
      renderPngOverview: vi.fn(),
      bibliographyEntries: vi.fn(async () => [{
        key: 'knuth1984',
        title: 'Literate Programming',
        citationSource: '@knuth1984'
      }]),
      documentNodes: vi.fn(async () => [documentNode]),
      documentReuseItems: vi.fn(async () => [documentReuseItem]),
      prepareDocumentReuseInsertion: vi.fn(async () => documentNodeMovePlan),
      prepareDocumentNodeMove: vi.fn(async () => documentNodeMovePlan),
      prepareDocumentNodeHierarchyChange: vi.fn(async () => documentNodeMovePlan),
      prepareDocumentNodeDuplicate: vi.fn(async () => documentNodeMovePlan),
      prepareFunctionArgumentMutation: vi.fn(async () => documentNodeMovePlan),
      compileToIncrementalSvgFrame: vi.fn(async () => ({
        sourceRevision: workspace.sourceRevision,
        frameKind: 'new' as const,
        byteLength: 8,
        frameBase64: Buffer.from('new,test').toString('base64')
      })),
      prepareSourceEdit: vi.fn(async (request) => ({
        replacement: request.replacement
      })),
      prepareSourceCommand: vi.fn(async () => null),
      prepareMarkdownPaste: vi.fn(async () => ({
        source: '= Heading',
        importedMath: { inline: false, display: false }
      })),
      prepareContentPaste: vi.fn(async () => ({
        detectedFormat: 'markdown' as const,
        plainSource: 'plain',
        markdownSource: '= Heading',
        typstSource: '# Heading',
        importedMath: { inline: false, display: false }
      })),
      prepareMathInsertion: vi.fn(async () => ({ replacement: '$x$' })),
      inspectTable: vi.fn(async () => ({
        model: {
          columns: 1, rows: [['']], headerRows: 0, preset: 'plain' as const,
          figure: false, caption: 'Table caption'
        },
        existing: false,
        editable: true,
        structureEditable: true,
        captionEditable: true
      })),
      prepareTableEdit: vi.fn(async () => ({ replacement: '#table(columns: 1, [])' })),
      inspectMermaid: vi.fn(async () => ({
        model: { source: 'flowchart TD\n  A --> B' },
        existing: false
      })),
      prepareMermaidEdit: vi.fn(async () => ({ replacement: '```mermaid\nA --> B\n```' })),
      inspectSlideDeck: vi.fn(async () => ({
        kind: 'touying' as const,
        pages: [{ pageIndex: 0, logicalSlideIndex: 0, overlayIndex: 0 }],
        logicalSlides: [{
          logicalSlideIndex: 0,
          firstPageIndex: 0,
          lastPageIndex: 0,
          range
        }],
        insertions: ['section' as const, 'heading' as const, 'slide' as const],
        supportsSpeakerNotes: true
      })),
      prepareSlideEdit: vi.fn(async () => null),
      inspectLink: vi.fn(async () => ({
        model: {
          destinationKind: 'url' as const,
          destination: 'https://example.com',
          title: 'Example'
        },
        range
      })),
      prepareLinkEdit: vi.fn(async () => ({ replacement: '#link("url")[title]' })),
      prepareDocumentSetup: vi.fn(async () => ({ replacement: '#set page(paper: "a4")' })),
      preparePreambleInsertion: vi.fn(async () => ({
        replacement: '#set text(font: "Libertinus Serif")'
      })),
      preparePackagePrefix: vi.fn(async () => ({ replacement: '#import "@preview/cetz:0.5.2"' })),
      inspectTheoremInsertion: vi.fn(async () => ({ bindingAvailable: false })),
      prepareTheoremInsertion: vi.fn(async () => ({ replacement: '#theorem[Title][Body]' })),
      documentTargetForSourceOffset: vi.fn(async () => ({ kind: 'text' as const, range })),
      documentTargetForVisualNavigation: vi.fn(async () => ({
        target: { kind: 'text' as const, range },
        position: { pageIndex: 0, x: 24, y: 48, height: 12, kind: 'text' as const },
        preferredX: 24
      })),
      inspectDocumentContext: vi.fn(async () => ({
        kind: 'paragraph' as const,
        range,
        styles: []
      })),
      documentPrefixRange: vi.fn(async () => range),
      labelAttachTargetForSourceOffset: vi.fn(async () => ({
        kind: 'visibleStructure' as const,
        range
      })),
      resolveSourceRangeForHit: vi.fn(async () => range),
      documentLinkTargetForHit: vi.fn(async () => null),
      renderedPositionsForSourceOffset: vi.fn(),
      renderedSelectionBoxesForSourceRange: vi.fn(async () => [
        { pageIndex: 0, x: 10, y: 20, width: 30, height: 12 }
      ]),
      renderedSelectionBoxesForSourceRanges: vi.fn(async () => [[
        { pageIndex: 0, x: 10, y: 20, width: 30, height: 12 }
      ]]),
      selectionLadderForSourceRange: vi.fn(async () => [range]),
      standaloneCopyCandidateForSourceRange: vi.fn(async () => range)
    }
    const handlers = new Map<string, (event: unknown, request: unknown) => unknown>()

    registerDocumentIntelligenceIpc(
      {
        handle(channel, handler) {
          handlers.set(channel, handler)
        }
      },
      service
    )

    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.bibliographyEntries)?.({}, { workspace })
    ).resolves.toEqual([{
      key: 'knuth1984',
      title: 'Literate Programming',
      citationSource: '@knuth1984'
    }])
    expect(service.bibliographyEntries).toHaveBeenCalledWith({ workspace })

    const documentNodesRequest = { workspace, filePath: mainFilePath }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.documentNodes)?.(
        {},
        documentNodesRequest
      )
    ).resolves.toEqual([documentNode])
    expect(service.documentNodes).toHaveBeenCalledWith(documentNodesRequest)

    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.documentReuseItems)?.(
        {},
        documentNodesRequest
      )
    ).resolves.toEqual([documentReuseItem])
    expect(service.documentReuseItems).toHaveBeenCalledWith(documentNodesRequest)

    const documentReuseInsertionRequest = {
      ...documentNodesRequest,
      itemId: documentReuseItem.id,
      targetSource: 'Target',
      startOffset: 0,
      endOffset: 0
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentReuseInsertion)?.(
        {},
        documentReuseInsertionRequest
      )
    ).resolves.toEqual(documentNodeMovePlan)
    expect(service.prepareDocumentReuseInsertion).toHaveBeenCalledWith(
      documentReuseInsertionRequest
    )

    const documentNodeMoveRequest = {
      ...documentNodesRequest,
      nodeId: 'root:0:heading',
      targetId: 'root:1:paragraph',
      position: 'after' as const
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentNodeMove)?.(
        {},
        documentNodeMoveRequest
      )
    ).resolves.toEqual(documentNodeMovePlan)
    expect(service.prepareDocumentNodeMove).toHaveBeenCalledWith(documentNodeMoveRequest)

    const documentNodeHierarchyRequest = {
      ...documentNodesRequest,
      nodeId: 'root:1:list',
      direction: 'indent' as const
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentNodeHierarchyChange)?.(
        {},
        documentNodeHierarchyRequest
      )
    ).resolves.toEqual(documentNodeMovePlan)
    expect(service.prepareDocumentNodeHierarchyChange).toHaveBeenCalledWith(
      documentNodeHierarchyRequest
    )

    const documentNodeDuplicateRequest = {
      ...documentNodesRequest,
      nodeId: 'root:0:heading'
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentNodeDuplicate)?.(
        {},
        documentNodeDuplicateRequest
      )
    ).resolves.toEqual(documentNodeMovePlan)
    expect(service.prepareDocumentNodeDuplicate).toHaveBeenCalledWith(
      documentNodeDuplicateRequest
    )

    const functionArgumentMutationRequest = {
      ...documentNodesRequest,
      callStartOffset: 0,
      callEndOffset: 24,
      mutation: {
        kind: 'insertNamed' as const,
        name: 'gutter',
        value: '1em'
      }
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.prepareFunctionArgumentMutation)?.(
        {},
        functionArgumentMutationRequest
      )
    ).resolves.toEqual(documentNodeMovePlan)
    expect(service.prepareFunctionArgumentMutation).toHaveBeenCalledWith(
      functionArgumentMutationRequest
    )

    const linkHitRequest = {
      workspace,
      hit: {
        pageIndex: 0,
        pagePoint: { x: 12, y: 16 },
        pageSize: { width: 100, height: 100 },
        pageOffset: { x: 0, y: 0 },
        renderGeneration: 1,
        sourceRevision: 1
      }
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.documentLinkTargetForHit)?.(
        {},
        linkHitRequest
      )
    ).resolves.toBeNull()
    expect(service.documentLinkTargetForHit).toHaveBeenCalledWith(linkHitRequest)

    const sourceCommandRequest = {
      source: '#underline[Hello]',
      startOffset: 0,
      endOffset: '#underline[Hello]'.length,
      command: 'toggleUnderline' as const
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.prepareSourceCommand)?.(
        {},
        sourceCommandRequest
      )
    ).resolves.toBeNull()
    expect(service.prepareSourceCommand).toHaveBeenCalledWith(sourceCommandRequest)

    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.resolveSourceRangeForHit)?.({}, {
        workspace,
        hit
      })
    ).resolves.toEqual(range)
    expect(service.resolveSourceRangeForHit).toHaveBeenCalledWith({ workspace, hit })

    const contextRequest = {
      workspace,
      filePath: mainFilePath,
      startOffset: 0,
      endOffset: 5,
      includeStructuralActions: true
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.inspectDocumentContext)?.(
        {},
        contextRequest
      )
    ).resolves.toEqual({ kind: 'paragraph', range, styles: [] })
    expect(service.inspectDocumentContext).toHaveBeenCalledWith(contextRequest)

    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.compileToIncrementalSvgFrame)?.({}, {
        workspace,
        full: true
      })
    ).resolves.toEqual({
      sourceRevision: workspace.sourceRevision,
      frameKind: 'new',
      byteLength: 8,
      frameBase64: Buffer.from('new,test').toString('base64')
    })
    expect(service.compileToIncrementalSvgFrame).toHaveBeenCalledWith({
      workspace,
      full: true
    })

    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.prepareSourceEdit)?.({}, {
        workspace,
        filePath: mainFilePath,
        startOffset: 0,
        endOffset: 0,
        replacement: '#val'
      })
    ).resolves.toEqual({ replacement: '#val' })
    expect(service.prepareSourceEdit).toHaveBeenCalledWith({
      workspace,
      filePath: mainFilePath,
      startOffset: 0,
      endOffset: 0,
      replacement: '#val'
    })

    const documentSetupRequest = {
      workspace,
      filePath: mainFilePath,
      model: {
        includePage: true,
        includeText: false,
        includeParagraph: false,
        paper: 'a4' as const,
        landscape: false,
        marginHorizontalMm: 20,
        marginVerticalMm: 20,
        columns: 1,
        pageNumbering: false,
        fontFamily: 'Libertinus Serif',
        fontSizePt: 11,
        justify: false,
        leadingEm: 0.65,
        paragraphSpacingEm: 1.2,
        firstLineIndentEm: 0
      }
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.prepareDocumentSetup)?.(
        {},
        documentSetupRequest
      )
    ).resolves.toEqual({ replacement: '#set page(paper: "a4")' })
    expect(service.prepareDocumentSetup).toHaveBeenCalledWith(documentSetupRequest)

    const preambleInsertionRequest = {
      workspace,
      filePath: mainFilePath,
      preamble: '#set text(font: "Libertinus Serif")'
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.preparePreambleInsertion)?.(
        {},
        preambleInsertionRequest
      )
    ).resolves.toEqual({ replacement: '#set text(font: "Libertinus Serif")' })
    expect(service.preparePreambleInsertion).toHaveBeenCalledWith(
      preambleInsertionRequest
    )

    const mathInsertionRequest = {
      workspace,
      filePath: mainFilePath,
      startOffset: 0,
      endOffset: 0,
      latex: 'x^2',
      placement: 'inline' as const,
      mathConversionMode: 'mitex' as const
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.prepareMathInsertion)?.(
        {},
        mathInsertionRequest
      )
    ).resolves.toEqual({ replacement: '$x$' })
    expect(service.prepareMathInsertion).toHaveBeenCalledWith(mathInsertionRequest)

    const mermaidRequest = {
      workspace,
      filePath: mainFilePath,
      startOffset: 0,
      endOffset: 0
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.inspectMermaid)?.({}, mermaidRequest)
    ).resolves.toEqual({
      model: { source: 'flowchart TD\n  A --> B' },
      existing: false
    })
    expect(service.inspectMermaid).toHaveBeenCalledWith(mermaidRequest)

    const mermaidEditRequest = {
      ...mermaidRequest,
      model: { source: 'flowchart TD\n  A --> B' }
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.prepareMermaidEdit)?.(
        {},
        mermaidEditRequest
      )
    ).resolves.toEqual({ replacement: '```mermaid\nA --> B\n```' })
    expect(service.prepareMermaidEdit).toHaveBeenCalledWith(mermaidEditRequest)

    const slideRequest = { workspace, filePath: mainFilePath }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.inspectSlideDeck)?.({}, slideRequest)
    ).resolves.toMatchObject({ kind: 'touying', supportsSpeakerNotes: true })
    expect(service.inspectSlideDeck).toHaveBeenCalledWith(slideRequest)

    const slideEditRequest = {
      ...slideRequest,
      action: { kind: 'duplicate' as const, logicalSlideIndex: 0 }
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.prepareSlideEdit)?.(
        {},
        slideEditRequest
      )
    ).resolves.toBeNull()
    expect(service.prepareSlideEdit).toHaveBeenCalledWith(slideEditRequest)

    const linkRequest = {
      workspace,
      filePath: mainFilePath,
      startOffset: 0,
      endOffset: 5
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.inspectLink)?.({}, linkRequest)
    ).resolves.toEqual({
      model: {
        destinationKind: 'url',
        destination: 'https://example.com',
        title: 'Example'
      },
      range
    })
    expect(service.inspectLink).toHaveBeenCalledWith(linkRequest)

    const linkEditRequest = {
      ...linkRequest,
      model: {
        destinationKind: 'url' as const,
        destination: 'https://typst.app',
        title: 'Typst'
      }
    }
    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.prepareLinkEdit)?.({}, linkEditRequest)
    ).resolves.toEqual({ replacement: '#link("url")[title]' })
    expect(service.prepareLinkEdit).toHaveBeenCalledWith(linkEditRequest)

    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.renderedSelectionBoxesForSourceRange)?.({}, {
        workspace,
        filePath: mainFilePath,
        startOffset: 0,
        endOffset: 5
      })
    ).resolves.toEqual([{ pageIndex: 0, x: 10, y: 20, width: 30, height: 12 }])
    expect(service.renderedSelectionBoxesForSourceRange).toHaveBeenCalledWith({
      workspace,
      filePath: mainFilePath,
      startOffset: 0,
      endOffset: 5
    })

    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.selectionLadderForSourceRange)?.({}, {
        workspace,
        filePath: mainFilePath,
        startOffset: 0,
        endOffset: 5
      })
    ).resolves.toEqual([range])
    expect(service.selectionLadderForSourceRange).toHaveBeenCalledWith({
      workspace,
      filePath: mainFilePath,
      startOffset: 0,
      endOffset: 5
    })

    await expect(
      handlers.get(
        DOCUMENT_INTELLIGENCE_CHANNELS.standaloneCopyCandidateForSourceRange
      )?.({}, {
        workspace,
        filePath: mainFilePath,
        startOffset: 2,
        endOffset: 8
      })
    ).resolves.toEqual(range)
    expect(service.standaloneCopyCandidateForSourceRange).toHaveBeenCalledWith({
      workspace,
      filePath: mainFilePath,
      startOffset: 2,
      endOffset: 8
    })

    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.documentTargetForSourceOffset)?.({}, {
        workspace,
        filePath: mainFilePath,
        offset: 2,
        context: {
          selectedStartOffset: 0,
          selectedEndOffset: 8,
          direction: 'right'
        }
      })
    ).resolves.toEqual({ kind: 'text', range })
    expect(service.documentTargetForSourceOffset).toHaveBeenCalledWith({
      workspace,
      filePath: mainFilePath,
      offset: 2,
      context: {
        selectedStartOffset: 0,
        selectedEndOffset: 8,
        direction: 'right'
      }
    })

    const visualTargetRequest = {
      workspace,
      filePath: mainFilePath,
      offset: 2,
      direction: 'down' as const,
      granularity: 'character' as const,
      origin: { pageIndex: 0, x: 24, y: 20, height: 12 },
      preferredX: 24,
      allowedFilePaths: [mainFilePath]
    }
    await expect(
      handlers.get(
        DOCUMENT_INTELLIGENCE_CHANNELS.documentTargetForVisualNavigation
      )?.({}, visualTargetRequest)
    ).resolves.toEqual({
      target: { kind: 'text', range },
      position: { pageIndex: 0, x: 24, y: 48, height: 12, kind: 'text' },
      preferredX: 24
    })
    expect(service.documentTargetForVisualNavigation).toHaveBeenCalledWith(
      visualTargetRequest
    )

    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.documentPrefixRange)?.({}, {
        workspace,
        filePath: mainFilePath
      })
    ).resolves.toEqual(range)
    expect(service.documentPrefixRange).toHaveBeenCalledWith({
      workspace,
      filePath: mainFilePath
    })

    await expect(
      handlers.get(DOCUMENT_INTELLIGENCE_CHANNELS.labelAttachTargetForSourceOffset)?.({}, {
        workspace,
        filePath: mainFilePath,
        offset: 5
      })
    ).resolves.toEqual({ kind: 'visibleStructure', range })
    expect(service.labelAttachTargetForSourceOffset).toHaveBeenCalledWith({
      workspace,
      filePath: mainFilePath,
      offset: 5
    })
  })

  test('calls the real Tinymist sidecar provider from the desktop main boundary', async () => {
    const source = [
      '#set page(margin: 20pt)',
      'Alpha repeat repeat omega.',
      '#let card(body) = body',
      '#stack(card([One]), card([Two]))',
      ''
    ].join('\n')
    const firstRepeatOffset = source.indexOf('repeat')
    const secondRepeatOffset = source.lastIndexOf('repeat')
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const service = createDocumentIntelligenceService({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const positions = await service.renderedPositionsForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: firstRepeatOffset + 2
      })
      expect(positions.length).toBeGreaterThan(0)
      expect(positions[0].height).toBeGreaterThan(0)

      const range = await service.resolveSourceRangeForHit({
        workspace,
        mode: 'nearest',
        hit: createRenderedHit({
          pageIndex: positions[0].pageIndex,
          pagePoint: caretHitPoint(positions[0]),
          pageSize: { width: 595, height: 842 },
          pageOffset: { x: 0, y: 0 },
          renderGeneration: workspace.renderGeneration,
          sourceRevision: workspace.sourceRevision
        })
      })

      expect(range?.filePath).toBe(mainFilePath)
      expect(range?.start.offset).toBeGreaterThanOrEqual(firstRepeatOffset)
      expect(range?.end.offset).toBeLessThan(secondRepeatOffset)

      const cardStart = source.indexOf('card([One])')
      const cardEnd = cardStart + 'card([One])'.length
      const context = await service.inspectDocumentContext({
        workspace,
        filePath: mainFilePath,
        startOffset: cardStart,
        endOffset: cardEnd,
        includeStructuralActions: true
      })
      expect(context?.structuralActions).toMatchObject({
        duplicateBelow: true,
        insertBelow: false,
        delete: false
      })

      const colorPlan = await service.prepareSourceCommand({
        source: 'Color',
        startOffset: 0,
        endOffset: 5,
        command: 'setTextColor',
        value: 'D73A49'
      })
      expect(colorPlan?.edits).toEqual([{
        startOffset: 0,
        endOffset: 5,
        replacement: '#text(fill: rgb("#d73a49"))[Color]'
      }])
    } finally {
      service.dispose?.()
    }
  }, 60_000)

  test('compiles real SVG pages from the desktop main boundary', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: '#set page(margin: 20pt)\n= Tylina\n\nHello real Typst render.\n'
      }
    })
    const service = createDocumentIntelligenceService({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const pages = await service.compileToSvgPages({ workspace })

      expect(pages.length).toBeGreaterThan(0)
      expect(pages[0].pageIndex).toBe(0)
      expect(pages[0].pageSize.width).toBeGreaterThan(0)
      expect(pages[0].pageSize.height).toBeGreaterThan(0)
      expect(pages[0].svg).toContain('<svg')

      const pngPage = await service.renderPngPage({
        workspace,
        pageIndex: 0,
        ppi: 72
      })
      expect(pngPage.pageIndex).toBe(0)
      expect(pngPage.pixelWidth).toBe(Math.round(pngPage.pageSize.width))
      expect(pngPage.pixelHeight).toBe(Math.round(pngPage.pageSize.height))
      expect(
        Buffer.from(pngPage.pngBase64, 'base64').subarray(0, 8).toString('hex')
      ).toBe('89504e470d0a1a0a')

      const overview = await service.renderPngOverview({
        workspace,
        startPageIndex: 0,
        pageCount: 8,
        ppi: 48
      })
      expect(overview.totalPageCount).toBe(1)
      expect(overview.pages).toHaveLength(1)
      expect(overview.pages[0].ppi).toBe(48)

      const frame = await service.compileToIncrementalSvgFrame({
        workspace,
        full: true
      })
      expect(frame.sourceRevision).toBe(workspace.sourceRevision)
      expect(frame.frameKind).toBe('new')
      expect(frame.byteLength).toBeGreaterThan(0)
      expect(Buffer.from(frame.frameBase64, 'base64').toString('utf8')).toMatch(/^new,/u)
    } finally {
      service.dispose?.()
    }
  }, 60_000)

  test('maps source ranges to rendered selection boxes from the desktop main boundary', async () => {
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
    const service = createDocumentIntelligenceService({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const boxes = await service.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: selectionStart,
        endOffset: selectionEnd
      })

      expect(boxes.length).toBeGreaterThanOrEqual(2)
      expect(boxes.every((box) => box.pageIndex === 0)).toBe(true)
      expect(boxes.every((box) => box.width > 0 && box.height > 0)).toBe(true)
    } finally {
      service.dispose?.()
    }
  }, 60_000)

  test('returns selection ladder ranges from the desktop main boundary', async () => {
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
    const service = createDocumentIntelligenceService({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const ranges = await service.selectionLadderForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset: selectionStart,
        endOffset: selectionEnd
      })

      expect(
        ranges.some(
          (range) => range.start.offset === paragraphStart && range.end.offset === paragraphEnd
        )
      ).toBe(true)
    } finally {
      service.dispose?.()
    }
  }, 60_000)

  test('returns document targets from the desktop main boundary', async () => {
    const source = '#let title = [中文😀]\n\nAlpha\n#rect(width: 40pt, height: 20pt)\n#pagebreak()\nBeta\n\nGamma\n'
    const rectOffset = source.indexOf('#rect')
    const rectInteriorOffset = rectOffset + '#'.length
    const rectEnd = source.indexOf('\n#pagebreak')
    const pagebreakOffset = source.indexOf('#pagebreak')
    const pagebreakInteriorOffset = pagebreakOffset + '#'.length
    const emptyLineOffset = source.indexOf('\n\n') + 1
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]: source
      }
    })
    const service = createDocumentIntelligenceService({
      command: 'cargo',
      args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
      cwd: repoRootPath
    })

    try {
      const prefixRange = await service.documentPrefixRange({
        workspace,
        filePath: mainFilePath
      })
      const rectTarget = await service.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: rectInteriorOffset
      })
      const pagebreakTarget = await service.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: pagebreakInteriorOffset
      })
      const emptyLineTarget = await service.documentTargetForSourceOffset({
        workspace,
        filePath: mainFilePath,
        offset: emptyLineOffset
      })

      expect(prefixRange.start.offset).toBe(0)
      expect(prefixRange.end.offset).toBe(source.indexOf('Alpha'))
      expect(rectTarget?.kind).toBe('visibleStructure')
      expect(source.slice(rectTarget?.range.start.offset, rectTarget?.range.end.offset)).toBe(
        source.slice(rectOffset, rectEnd)
      )
      expect(pagebreakTarget?.kind).toBe('invisibleSource')
      expect(emptyLineTarget).toBeNull()
    } finally {
      service.dispose?.()
    }
  }, 60_000)
})
