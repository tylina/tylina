import type { SlowEngineOperation } from './engine-operations'
import type { ENGINE_OPERATIONS_EN } from './locale-engine-operations'

type Label = keyof typeof ENGINE_OPERATIONS_EN
const kinds: Record<string, Label> = {
  compileToIncrementalSvgFrame: 'engine.typesetting', compileToSvgPages: 'engine.typesetting',
  renderPageSummary: 'engine.typesetting', renderPngPage: 'engine.rendering', renderPngOverview: 'engine.rendering',
  validateWorkspace: 'engine.checking', bibliographyEntries: 'engine.bibliography',
  documentNodes: 'engine.structure', documentReuseItems: 'engine.structure',
  inspectSlideDeck: 'engine.slides', discoverSlideConstructors: 'engine.slides',
  sourceOffsetToRenderedPositions: 'engine.position', documentTargetForSourceOffset: 'engine.position',
  documentTargetForVisualNavigation: 'engine.position', documentTargetForHit: 'engine.position',
  resolveSourceRangeForHit: 'engine.selection', selectionLadderForSourceRange: 'engine.selection',
  sourceRangeToRenderedSelectionBoxes: 'engine.selection', sourceRangesToRenderedSelectionBoxGroups: 'engine.selection',
  standaloneCopyCandidateForSourceRange: 'engine.copy',
  prepareSourceEdit: 'engine.edit', prepareSourceCommand: 'engine.edit', prepareContentPaste: 'engine.edit',
  prepareMarkdownPaste: 'engine.edit', prepareTableEdit: 'engine.edit', prepareSlideEdit: 'engine.edit',
  'textDocument/hover': 'engine.hover', 'textDocument/completion': 'engine.completion',
  'completionItem/resolve': 'engine.completion', 'textDocument/formatting': 'engine.formatting',
  'textDocument/definition': 'engine.position', 'textDocument/references': 'engine.position'
}
const phases: Partial<Record<NonNullable<SlowEngineOperation['progress']>['phase'], Label>> = {
  queued: 'engine.queued', initializing: 'engine.initializing',
  files: 'engine.files', fonts: 'engine.fonts', packages: 'engine.packages', dependencies: 'engine.dependencies'
}
export function engineOperationLabel(operation: SlowEngineOperation): Label {
  return (operation.progress && phases[operation.progress.phase])
    ?? kinds[operation.kind] ?? (operation.lane === 'language' ? 'engine.source' : 'engine.document')
}
