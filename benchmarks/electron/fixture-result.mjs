import { posix, relative, sep } from 'node:path'

import {
  createDurationSummary,
  createValueSummary
} from '../lib/statistics.mjs'
import {
  createActionSidecarMetrics,
  createFeedbackProviderPhaseMetrics,
  createInteractionPhaseMetrics,
  createMainSidecarMetrics,
  createPointerDragMetrics,
  createRequestCountMetrics,
  createRendererPhaseMetrics
} from './metrics.mjs'

export function createFixtureResult({
  fixture,
  browserVersion,
  dimensions,
  samples,
  viewportSamples,
  mainSidecarSamples,
  processMemorySamples,
  processMemoryCheckpoints = {},
  rendererHeapCheckpoints = {},
  interactionObservations = {},
  tracePath,
  traceMetrics,
  environment
}) {
  const {
    insert: insertSamples,
    remove: removeSamples,
    burstInsert: burstInsertSamples,
    burstRemove: burstRemoveSamples,
    paste: pasteSamples,
    ime: imeSamples,
    selection: selectionSamples,
    pointerDrag: pointerDragSamples,
    pointerDragSingleMove: pointerDragSingleMoveSamples,
    pointerDragPaced: pointerDragPacedSamples
  } = samples
  const imeDraftSamples = imeSamples.map((sample) => sample.draft)
  const imeCommitSamples = imeSamples.map((sample) => sample.commit)
  const editMetric = (actionSamples, key) => createDurationSummary(
    actionSamples.map((sample) => sample[key])
  )
  const rendererMetrics = {
    ...createRendererPhaseMetrics('inputRenderer', insertSamples),
    ...createRendererPhaseMetrics('backspaceRenderer', removeSamples),
    ...createRendererPhaseMetrics('burstInputRenderer', burstInsertSamples),
    ...createRendererPhaseMetrics('burstBackspaceRenderer', burstRemoveSamples),
    ...createRendererPhaseMetrics('pasteRenderer', pasteSamples),
    ...createRendererPhaseMetrics('imePreeditRenderer', imeDraftSamples),
    ...createRendererPhaseMetrics('imeCommitRenderer', imeCommitSamples)
  }
  const feedbackProviderMetrics = {
    ...createFeedbackProviderPhaseMetrics('inputFeedbackProvider', insertSamples),
    ...createFeedbackProviderPhaseMetrics('backspaceFeedbackProvider', removeSamples),
    ...createFeedbackProviderPhaseMetrics(
      'burstInputFeedbackProvider',
      burstInsertSamples
    ),
    ...createFeedbackProviderPhaseMetrics(
      'burstBackspaceFeedbackProvider',
      burstRemoveSamples
    ),
    ...createFeedbackProviderPhaseMetrics('pasteFeedbackProvider', pasteSamples),
    ...createFeedbackProviderPhaseMetrics(
      'imePreeditFeedbackProvider',
      imeDraftSamples
    ),
    ...createFeedbackProviderPhaseMetrics(
      'imeCommitFeedbackProvider',
      imeCommitSamples
    ),
    ...createFeedbackProviderPhaseMetrics('selectionFeedbackProvider', selectionSamples)
  }
  const sourceInteractionMetrics = {
    ...createInteractionPhaseMetrics('inputInteraction', insertSamples),
    ...createInteractionPhaseMetrics('backspaceInteraction', removeSamples),
    ...createInteractionPhaseMetrics('burstInputInteraction', burstInsertSamples),
    ...createInteractionPhaseMetrics(
      'burstBackspaceInteraction',
      burstRemoveSamples
    ),
    ...createInteractionPhaseMetrics('pasteInteraction', pasteSamples),
    ...createInteractionPhaseMetrics('imePreeditInteraction', imeDraftSamples),
    ...createInteractionPhaseMetrics('imeCommitInteraction', imeCommitSamples)
  }
  return {
    schemaVersion: 1,
    suite: 'electron',
    variant: `electron-${environment.electronMode}-release-sidecar`,
    profile: environment.profile,
    environment: `electron-${environment.electronMode}-release-sidecar`,
    browser: browserVersion.product,
    fixture: fixture.id,
    fixtureName: fixture.name,
    mappingKind: fixture.mappingKind,
    samples: environment.sampleCount,
    sourceBytes: fixture.sourceBytes,
    sourceSha256: fixture.sourceSha256,
    ...(tracePath
      ? {
          tracePath: relative(environment.repoRootPath, tracePath)
            .split(sep)
            .join(posix.sep)
        }
      : {}),
    pages: dimensions.pages,
    domElements: dimensions.domElements,
    metrics: {
      inputCanonicalAccept: editMetric(insertSamples, 'canonicalAcceptMs'),
      inputPreview: editMetric(insertSamples, 'previewMs'),
      inputFeedback: editMetric(insertSamples, 'feedbackMs'),
      inputFirstSvgMutation: editMetric(insertSamples, 'firstSvgMutationMs'),
      backspaceCanonicalAccept: editMetric(removeSamples, 'canonicalAcceptMs'),
      backspacePreview: editMetric(removeSamples, 'previewMs'),
      backspaceFeedback: editMetric(removeSamples, 'feedbackMs'),
      backspaceFirstSvgMutation: editMetric(removeSamples, 'firstSvgMutationMs'),
      pasteCanonicalAccept: editMetric(pasteSamples, 'canonicalAcceptMs'),
      pastePreview: editMetric(pasteSamples, 'previewMs'),
      pasteFeedback: editMetric(pasteSamples, 'feedbackMs'),
      pasteFirstSvgMutation: editMetric(pasteSamples, 'firstSvgMutationMs'),
      imePreeditState: editMetric(imeDraftSamples, 'canonicalAcceptMs'),
      imePreeditPreview: editMetric(imeDraftSamples, 'previewMs'),
      imePreeditFeedback: editMetric(imeDraftSamples, 'feedbackMs'),
      imePreeditFirstSvgMutation:
        editMetric(imeDraftSamples, 'firstSvgMutationMs'),
      imeCommitCanonicalAccept:
        editMetric(imeCommitSamples, 'canonicalAcceptMs'),
      imeCommitPreview: editMetric(imeCommitSamples, 'previewMs'),
      imeCommitFeedback: editMetric(imeCommitSamples, 'feedbackMs'),
      imeCommitFirstSvgMutation:
        editMetric(imeCommitSamples, 'firstSvgMutationMs'),
      inputFeedbackQueryStart: editMetric(insertSamples, 'feedbackQueryStartMs'),
      inputFeedbackQueryEnd: editMetric(insertSamples, 'feedbackQueryEndMs'),
      backspaceFeedbackQueryStart: editMetric(
        removeSamples,
        'feedbackQueryStartMs'
      ),
      backspaceFeedbackQueryEnd: editMetric(removeSamples, 'feedbackQueryEndMs'),
      burstInputFirstCanonicalAccept: editMetric(
        burstInsertSamples,
        'canonicalAcceptMs'
      ),
      burstInputFinalCanonicalAccept: editMetric(
        burstInsertSamples,
        'finalCanonicalAcceptMs'
      ),
      burstInputPreview: editMetric(burstInsertSamples, 'previewMs'),
      burstInputFeedback: editMetric(burstInsertSamples, 'feedbackMs'),
      burstBackspaceFirstCanonicalAccept: editMetric(
        burstRemoveSamples,
        'canonicalAcceptMs'
      ),
      burstBackspaceFinalCanonicalAccept: editMetric(
        burstRemoveSamples,
        'finalCanonicalAcceptMs'
      ),
      burstBackspacePreview: editMetric(burstRemoveSamples, 'previewMs'),
      burstBackspaceFeedback: editMetric(burstRemoveSamples, 'feedbackMs'),
      burstInputObservedSourceRevisions: createValueSummary(
        burstInsertSamples.map((sample) => sample.observedSourceRevisions),
        'count'
      ),
      burstBackspaceObservedSourceRevisions: createValueSummary(
        burstRemoveSamples.map((sample) => sample.observedSourceRevisions),
        'count'
      ),
      burstInputEditorStateEvents: createValueSummary(
        burstInsertSamples.map((sample) => sample.editorStateEvents),
        'count'
      ),
      burstBackspaceEditorStateEvents: createValueSummary(
        burstRemoveSamples.map((sample) => sample.editorStateEvents),
        'count'
      ),
      burstInputSvgMutationBatches: createValueSummary(
        burstInsertSamples.map((sample) => sample.svgMutationBatches),
        'count'
      ),
      burstBackspaceSvgMutationBatches: createValueSummary(
        burstRemoveSamples.map((sample) => sample.svgMutationBatches),
        'count'
      ),
      inputRetainedPreviousPreviewStateEvents:
        createRetainedPreviousPreviewSummary(insertSamples),
      backspaceRetainedPreviousPreviewStateEvents:
        createRetainedPreviousPreviewSummary(removeSamples),
      burstInputRetainedPreviousPreviewStateEvents:
        createRetainedPreviousPreviewSummary(burstInsertSamples),
      burstBackspaceRetainedPreviousPreviewStateEvents:
        createRetainedPreviousPreviewSummary(burstRemoveSamples),
      pasteRetainedPreviousPreviewStateEvents:
        createRetainedPreviousPreviewSummary(pasteSamples),
      imePreeditRetainedPreviousPreviewStateEvents:
        createRetainedPreviousPreviewSummary(imeDraftSamples),
      imeCommitRetainedPreviousPreviewStateEvents:
        createRetainedPreviousPreviewSummary(imeCommitSamples),
      inputLateStalePreviewStateEvents:
        createLateStalePreviewSummary(insertSamples),
      backspaceLateStalePreviewStateEvents:
        createLateStalePreviewSummary(removeSamples),
      burstInputLateStalePreviewStateEvents:
        createLateStalePreviewSummary(burstInsertSamples),
      burstBackspaceLateStalePreviewStateEvents:
        createLateStalePreviewSummary(burstRemoveSamples),
      pasteLateStalePreviewStateEvents:
        createLateStalePreviewSummary(pasteSamples),
      imePreeditLateStalePreviewStateEvents:
        createLateStalePreviewSummary(imeDraftSamples),
      imeCommitLateStalePreviewStateEvents:
        createLateStalePreviewSummary(imeCommitSamples),
      ...createRequestCountMetrics(burstInsertSamples, 'burstInputRequests'),
      ...createRequestCountMetrics(burstRemoveSamples, 'burstBackspaceRequests'),
      ...createRequestCountMetrics(pasteSamples, 'pasteRequests'),
      ...createRequestCountMetrics(imeSamples, 'imeRequests'),
      ...createActionSidecarMetrics('pasteSidecar', pasteSamples),
      selectionRange: createDurationSummary(
        selectionSamples.map((sample) => sample.rangeMs)
      ),
      selectionBoxes: createDurationSummary(
        selectionSamples.map((sample) => sample.boxesMs)
      ),
      selectionFeedbackQueryStart: createDurationSummary(
        selectionSamples.map((sample) => sample.feedbackQueryStartMs)
      ),
      selectionFeedbackQueryEnd: createDurationSummary(
        selectionSamples.map((sample) => sample.feedbackQueryEndMs)
      ),
      inputRenderedPositions: createValueSummary(
        insertSamples.map((sample) => sample.renderedPositionCount),
        'count'
      ),
      inputCaretDelta: createCaretDeltaSummary(insertSamples),
      backspaceRenderedPositions: createValueSummary(
        removeSamples.map((sample) => sample.renderedPositionCount),
        'count'
      ),
      backspaceCaretDelta: createCaretDeltaSummary(removeSamples),
      pasteSelectionSpan: createValueSummary(
        pasteSamples.map(
          (sample) =>
            sample.finalSelectionEndOffset - sample.finalSelectionStartOffset
        ),
        'utf16-code-units'
      ),
      imePreeditCanonicalRevisionDelta: createRevisionDeltaSummary(
        imeDraftSamples
      ),
      imeCommitCanonicalRevisionDelta: createRevisionDeltaSummary(
        imeCommitSamples
      ),
      imeEndToEndCaretDelta: createValueSummary(
        imeSamples.map(
          ({ draft, commit }) =>
            commit.finalCaretOffset - draft.baseCaretOffset
        ),
        'utf16-code-units'
      ),
      selectionBaseCaretOffset: createValueSummary(
        selectionSamples.map((sample) => sample.baseCaretOffset),
        'utf16-offset'
      ),
      selectionStartOffset: createValueSummary(
        selectionSamples.map((sample) => sample.selectedStartOffset),
        'utf16-offset'
      ),
      selectionEndOffset: createValueSummary(
        selectionSamples.map((sample) => sample.selectedEndOffset),
        'utf16-offset'
      ),
      selectionSourceSpan: createValueSummary(
        selectionSamples.map((sample) => sample.sourceSpan),
        'utf16-code-units'
      ),
      selectionRenderedBoxes: createValueSummary(
        selectionSamples.map((sample) => sample.boxCount),
        'count'
      ),
      ...createPointerDragMetrics('pointerDrag', pointerDragSamples),
      ...createPointerDragMetrics(
        'pointerDragSingleMove',
        pointerDragSingleMoveSamples
      ),
      ...createPointerDragMetrics('pointerDragPaced', pointerDragPacedSamples),
      scrollToLastPage: createDurationSummary(viewportSamples.scrollToLastPageMs),
      lastPageVisibleAfterScroll: createValueSummary(
        [viewportSamples.lastPageVisible ? 1 : 0],
        'boolean'
      ),
      firstPageVisibleAfterReturn: createValueSummary(
        [viewportSamples.firstPageVisibleAfterReturn ? 1 : 0],
        'boolean'
      ),
      slidesModeOpen: createDurationSummary([viewportSamples.slidesModeOpenMs]),
      slidesModeMemoryCycles: createValueSummary(
        [viewportSamples.slidesModeMemoryCycles],
        'count'
      ),
      slidesModePageVisible: createValueSummary(
        [viewportSamples.slidesModePageVisible ? 1 : 0],
        'boolean'
      ),
      slidesModeArrowFocusRetained: createValueSummary(
        [viewportSamples.slidesModeArrowFocusRetained ? 1 : 0],
        'boolean'
      ),
      slidesModeArrowVisitedPages: createValueSummary(
        [viewportSamples.slidesModeArrowVisitedPages],
        'count'
      ),
      slidesModeArrowSourceLensReached: createValueSummary(
        [viewportSamples.slidesModeArrowSourceLensReached ? 1 : 0],
        'boolean'
      ),
      ...(viewportSamples.slidesCustomConstructorDiscoveryMs === undefined
        ? {}
        : {
            slidesBottomThumbnailReady: createDurationSummary(
              [viewportSamples.slidesBottomThumbnailReadyMs]
            ),
            slidesCustomConstructorDiscovery: createDurationSummary(
              [viewportSamples.slidesCustomConstructorDiscoveryMs]
            ),
            slidesCustomConstructorRoundTrip: createValueSummary(
              [viewportSamples.slidesCustomConstructorRoundTrip ? 1 : 0],
              'boolean'
            )
          }),
      inputEditorStateEvents: createValueSummary(
        insertSamples.map((sample) => sample.editorStateEvents),
        'count'
      ),
      backspaceEditorStateEvents: createValueSummary(
        removeSamples.map((sample) => sample.editorStateEvents),
        'count'
      ),
      pasteEditorStateEvents: createValueSummary(
        pasteSamples.map((sample) => sample.editorStateEvents),
        'count'
      ),
      inputSvgMutationBatches: createValueSummary(
        insertSamples.map((sample) => sample.svgMutationBatches),
        'count'
      ),
      backspaceSvgMutationBatches: createValueSummary(
        removeSamples.map((sample) => sample.svgMutationBatches),
        'count'
      ),
      pasteSvgMutationBatches: createValueSummary(
        pasteSamples.map((sample) => sample.svgMutationBatches),
        'count'
      ),
      ...rendererMetrics,
      ...feedbackProviderMetrics,
      ...sourceInteractionMetrics,
      ...createMainSidecarMetrics(mainSidecarSamples),
      ...createProcessMemoryMetrics(processMemorySamples),
      ...createProcessMemoryCheckpointMetrics(processMemoryCheckpoints),
      ...createRendererHeapCheckpointMetrics(rendererHeapCheckpoints),
      ...createInteractionObservationMetrics(interactionObservations),
      ...traceMetrics
    }
  }
}

export function createInteractionObservationMetrics({
  initialDocumentPoint,
  generatedSemantic,
  documentCopy,
  customTable
}) {
  return {
    ...(initialDocumentPoint
      ? {
          initialDocumentPointFeedback: createDurationSummary([
            initialDocumentPoint.feedbackMs
          ])
        }
      : {}),
    ...(generatedSemantic?.length > 0
      ? {
          generatedSemanticInteractions: createValueSummary(
            [generatedSemantic.length],
            'count'
          ),
          generatedSemanticSelectionBoxes: createValueSummary(
            generatedSemantic.map((interaction) => interaction.selectionBoxes),
            'count'
          ),
          generatedSemanticLensMeasured: createValueSummary(
            generatedSemantic.map((interaction) => interaction.lensMeasured ? 1 : 0),
            'boolean'
          ),
          generatedSemanticSourceRevisionDelta: createValueSummary(
            generatedSemantic.map((interaction) => interaction.sourceRevisionDelta),
            'revision'
          )
        }
      : {}),
    ...(documentCopy?.length > 0
      ? {
          documentCopyInteractions: createValueSummary(
            [documentCopy.length],
            'count'
          ),
          documentCopyExactBytes: createValueSummary(
            documentCopy.map((interaction) => interaction.exactBytes),
            'bytes'
          ),
          documentCopyCompleteBytes: createValueSummary(
            documentCopy.map((interaction) => interaction.completeBytes),
            'bytes'
          ),
          documentCopySourceRevisionDelta: createValueSummary(
            documentCopy.map((interaction) => interaction.sourceRevisionDelta),
            'revision'
          ),
          documentCopyClipboardChoicesVerified: createValueSummary(
            documentCopy.map(
              (interaction) => interaction.clipboardChoicesVerified
            ),
            'count'
          ),
          documentCopyReverseSelectionVerified: createValueSummary(
            documentCopy.map(
              (interaction) => interaction.reverseSelectionVerified ? 1 : 0
            ),
            'boolean'
          ),
          documentCopyFocusReturned: createValueSummary(
            documentCopy.map(
              (interaction) => interaction.returnedFocus === 'document-input-bridge' ? 1 : 0
            ),
            'boolean'
          )
        }
      : {}),
    ...(customTable
      ? {
          customTableSourceRevisionDelta: createValueSummary(
            [customTable.sourceRevisionDelta],
            'revision'
          ),
          customTableUndoRevisionDelta: createValueSummary(
            [customTable.undoRevisionDelta],
            'revision'
          ),
          customTableSourcePreserved: createValueSummary(
            [customTable.sourcePreserved ? 1 : 0],
            'boolean'
          ),
          customTableRowColumnControlsEnabled: createValueSummary(
            [customTable.rowColumnControlsEnabled ? 1 : 0],
            'boolean'
          ),
          customTableStructuralEditsVerified: createValueSummary(
            [customTable.structuralEditsVerified.length],
            'count'
          ),
          customTableStandardPresetConversionAvailable: createValueSummary(
            [customTable.standardPresetConversionAvailable ? 1 : 0],
            'boolean'
          )
        }
      : {})
  }
}

function createRendererHeapCheckpointMetrics(checkpoints) {
  const fields = [
    'usedSize',
    'totalSize',
    'embedderHeapUsedSize',
    'backingStorageSize',
    'documents',
    'nodes',
    'jsEventListeners'
  ]
  return Object.fromEntries(
    Object.entries(checkpoints).flatMap(([name, checkpoint]) =>
      fields.map((field) => [
        `rendererHeapAfterGc:${name}:${field}`,
        createValueSummary(
          [checkpoint[field]],
          field === 'documents' || field === 'nodes' || field === 'jsEventListeners'
            ? 'count'
            : 'bytes'
        )
      ])
    )
  )
}

function createProcessMemoryCheckpointMetrics(checkpoints) {
  const roles = [
    'launcher',
    'dev-server',
    'electron-main',
    'renderer',
    'gpu',
    'utility',
    'sidecar',
    'lsp',
    'other'
  ]
  const metrics = {}
  for (const [name, sample] of Object.entries(checkpoints)) {
    metrics[`processTreeRssCheckpoint:${name}`] = createValueSummary(
      [sample.totalRssBytes],
      'bytes'
    )
    for (const role of roles) {
      metrics[`processTreeRssCheckpoint:${name}:${role}`] = createValueSummary(
        [sample.rssBytesByRole[role] ?? 0],
        'bytes'
      )
    }
  }
  return metrics
}

function createProcessMemoryMetrics(samples) {
  const roles = [
    'launcher',
    'dev-server',
    'electron-main',
    'renderer',
    'gpu',
    'utility',
    'sidecar',
    'lsp',
    'other'
  ]
  return {
    processTreeRss: createValueSummary(
      samples.map((sample) => sample.totalRssBytes),
      'bytes'
    ),
    processTreeProcesses: createValueSummary(
      samples.map((sample) => sample.processCount),
      'count'
    ),
    ...Object.fromEntries(roles.map((role) => [
      `processTreeRss:${role}`,
      createValueSummary(
        samples.map((sample) => sample.rssBytesByRole[role] ?? 0),
        'bytes'
      )
    ]))
  }
}

function createCaretDeltaSummary(samples) {
  return createValueSummary(
    samples.map((sample) => sample.finalCaretOffset - sample.baseCaretOffset),
    'utf16-code-units'
  )
}

function createRevisionDeltaSummary(samples) {
  return createValueSummary(
    samples.map((sample) => sample.finalRevision - sample.baseRevision),
    'count'
  )
}

function createRetainedPreviousPreviewSummary(samples) {
  return createValueSummary(
    samples.map((sample) => sample.retainedPreviousPreviewStateEvents),
    'count'
  )
}

function createLateStalePreviewSummary(samples) {
  return createValueSummary(
    samples.map((sample) => sample.lateStalePreviewStateEvents),
    'count'
  )
}
