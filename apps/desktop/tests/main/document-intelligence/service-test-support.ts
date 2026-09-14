import { vi } from 'vitest'
import type { SourceRange, WorkspaceState } from '@tylina/document-intelligence'

export function createDocumentIntelligenceServiceMock({
  range,
  workspace
}: {
  range: SourceRange
  workspace: WorkspaceState
}) {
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
    compilePresentationModel: vi.fn(async () => ({
      pages: [{
        pageIndex: 0,
        width: 240,
        height: 135,
        nonTextSvg: '<svg xmlns="http://www.w3.org/2000/svg"/>',
        nonTextPngBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
        elements: [],
        fallbackTextCount: 0,
        fallbackShapeCount: 0
      }],
      fonts: [],
      editableTextCount: 0,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    })),
    renderPageSummary: vi.fn(),
    renderPngPage: vi.fn(),
    renderPngOverview: vi.fn(),
    bibliographyEntries: vi.fn(async () => [{
      key: 'knuth1984',
      title: 'Literate Programming',
      citationSource: '@knuth1984'
    }]),
    evaluateExpression: vi.fn(async () => ({ value: 2 })),
    inspectBibliographyFile: vi.fn(async () => ({ entries: [] })),
    documentNodes: vi.fn(async () => [documentNode]),
    documentReuseItems: vi.fn(async () => [documentReuseItem]),
    prepareDocumentReuseInsertion: vi.fn(async () => documentNodeMovePlan),
    prepareDocumentNodeMove: vi.fn(async () => documentNodeMovePlan),
    prepareDocumentNodeHierarchyChange: vi.fn(async () => documentNodeMovePlan),
    prepareDocumentNodeDuplicate: vi.fn(async () => documentNodeMovePlan),
    prepareFunctionArgumentMutation: vi.fn(async () => documentNodeMovePlan),
    compileToIncrementalSvgFrame: vi.fn(async () => ({
      sourceRevision: workspace.sourceRevision,
      pageCount: 1,
      frameKind: 'new' as const,
      byteLength: 8,
      frameBase64: Buffer.from('new,test').toString('base64')
    })),
    prepareSourceEdit: vi.fn(async (request) => ({ replacement: request.replacement })),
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
        columns: 1,
        rows: [['']],
        headerRows: 0,
        preset: 'plain' as const,
        figure: false,
        caption: 'Table caption'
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
        subslideCount: 1,
        canAddSubslide: false,
        canDuplicate: true,
        canDelete: true,
        canMoveEarlier: false,
        canMoveLater: false,
        outlineKind: 'slide' as const,
        range
      }],
      insertions: [
        'section' as const,
        'subsection' as const,
        'dividedSlide' as const,
        'slide' as const
      ],
      supportsSpeakerNotes: true
    })),
    discoverSlideConstructors: vi.fn(async () => []),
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
    preparePackagePrefix: vi.fn(async () => ({
      replacement: '#import "@preview/cetz:0.5.2"'
    })),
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
    documentTargetForHit: vi.fn(async () => ({
      hitRange: range,
      target: { kind: 'text' as const, range }
    })),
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
  return { documentNode, documentNodeMovePlan, documentReuseItem, service }
}
