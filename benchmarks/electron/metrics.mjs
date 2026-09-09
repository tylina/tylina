import {
  createDurationSummary,
  createValueSummary
} from '../lib/statistics.mjs'

const SIDECAR_PERFORMANCE_PREFIX = 'TYLINA_SIDECAR_PERFORMANCE '

export function createRendererPhaseMetrics(prefix, samples) {
  return createPhaseMetrics(
    prefix,
    samples,
    'rendererPhases',
    'rendererPhaseCounts'
  )
}

export function createFeedbackProviderPhaseMetrics(prefix, samples) {
  return createPhaseMetrics(
    prefix,
    samples,
    'feedbackPhases',
    'feedbackPhaseCounts'
  )
}

export function createInteractionPhaseMetrics(prefix, samples) {
  return createPhaseMetrics(
    prefix,
    samples,
    'interactionPhases',
    'interactionPhaseCounts'
  )
}

export function createActionSidecarMetrics(prefix, samples) {
  const queryKinds = new Set(
    samples.flatMap(
      (sample) => (sample.sidecarSamples ?? []).map(({ queryKind }) => queryKind)
    )
  )
  return Object.fromEntries(
    [...queryKinds].sort().flatMap((queryKind) => [
      [
        `${prefix}Total:${queryKind}`,
        createDurationSummary(
          samples.map((sample) =>
            (sample.sidecarSamples ?? [])
              .filter((sidecarSample) => sidecarSample.queryKind === queryKind)
              .reduce((total, sidecarSample) => total + sidecarSample.durationMs, 0)
          )
        )
      ],
      [
        `${prefix}Samples:${queryKind}`,
        createValueSummary(
          samples.map(
            (sample) =>
              (sample.sidecarSamples ?? [])
                .filter((sidecarSample) => sidecarSample.queryKind === queryKind)
                .length
          ),
          'count'
        )
      ]
    ])
  )
}

function createPhaseMetrics(prefix, samples, sampleField, countField) {
  const phaseNames = new Set(
    samples.flatMap((sample) => Object.keys(sample[sampleField] ?? {}))
  )
  return Object.fromEntries(
    [...phaseNames].sort().flatMap((phase) => [
      [
        `${prefix}Total:${phase}`,
        createDurationSummary(
          samples.map((sample) => sample[sampleField]?.[phase] ?? 0)
        )
      ],
      [
        `${prefix}Samples:${phase}`,
        createValueSummary(
          samples.map((sample) => sample[countField]?.[phase] ?? 0),
          'count'
        )
      ]
    ])
  )
}

export function createPointerDragMetrics(prefix, samples) {
  return {
    [`${prefix}FirstRange`]: createDurationSummary(
      samples.map((sample) => sample.rangeMs)
    ),
    [`${prefix}SettledRange`]: createDurationSummary(
      samples.map((sample) => sample.settledRangeMs)
    ),
    [`${prefix}Boxes`]: createDurationSummary(
      samples.map((sample) => sample.boxesMs)
    ),
    [`${prefix}Dispatch`]: createDurationSummary(
      samples.map((sample) => sample.pointerDispatchMs)
    ),
    [`${prefix}PointerDownHandler`]: createDurationSummary(
      samples.map((sample) => sample.pointerDownHandlerMs)
    ),
    [`${prefix}FirstMoveHandler`]: createDurationSummary(
      samples.map((sample) => sample.firstMoveHandlerMs)
    ),
    [`${prefix}PointerUpHandler`]: createDurationSummary(
      samples.map((sample) => sample.pointerUpHandlerMs)
    ),
    [`${prefix}PointerDownToFirstMoveGap`]: createDurationSummary(
      samples.map((sample) => sample.pointerDownToFirstMoveGapMs)
    ),
    [`${prefix}LastMoveToPointerUpGap`]: createDurationSummary(
      samples.map((sample) => sample.lastMoveToPointerUpGapMs)
    ),
    [`${prefix}FirstRangeAfterMove`]: createDurationSummary(
      samples.map((sample) => sample.firstRangeAfterMoveMs)
    ),
    [`${prefix}SettledRangeAfterLastMove`]: createDurationSummary(
      samples.map((sample) => sample.settledRangeAfterLastMoveMs)
    ),
    [`${prefix}BoxesAfterLastMove`]: createDurationSummary(
      samples.map((sample) => sample.boxesAfterLastMoveMs)
    ),
    [`${prefix}FirstStateCommitAfterDispatch`]: createDurationSummary(
      samples.map((sample) => sample.firstStateCommitAfterDispatchMs)
    ),
    [`${prefix}SettledStateCommitAfterDispatch`]: createDurationSummary(
      samples.map((sample) => sample.settledStateCommitAfterDispatchMs)
    ),
    [`${prefix}BoxesAfterSettledRange`]: createDurationSummary(
      samples.map((sample) => sample.boxesAfterSettledRangeMs)
    ),
    [`${prefix}HitRequestSpan`]: createDurationSummary(
      samples.map((sample) => sample.hitRequestSpanMs)
    ),
    [`${prefix}HitRequests`]: createValueSummary(
      samples.map((sample) => sample.hitRequestCount),
      'count'
    ),
    [`${prefix}PeakPendingHitRequests`]: createValueSummary(
      samples.map((sample) => sample.peakPendingHitRequests),
      'count'
    ),
    [`${prefix}DispatchedMoves`]: createValueSummary(
      samples.map((sample) => sample.dispatchedMoves),
      'count'
    ),
    [`${prefix}SourceSpan`]: createValueSummary(
      samples.map((sample) => sample.sourceSpan),
      'utf16-code-units'
    ),
    [`${prefix}RenderedBoxes`]: createValueSummary(
      samples.map((sample) => sample.boxCount),
      'count'
    ),
    ...createInteractionPhaseMetrics(`${prefix}Interaction`, samples),
    ...createRequestCountMetrics(samples, `${prefix}Requests`)
  }
}

export function createRequestCountMetrics(
  samples,
  prefix
) {
  const queryKinds = new Set(
    samples.flatMap((sample) => Object.keys(sample.requestCounts))
  )
  return Object.fromEntries(
    [...queryKinds].sort().map((queryKind) => [
      `${prefix}:${queryKind}`,
      createValueSummary(
        samples.map((sample) => sample.requestCounts[queryKind] ?? 0),
        'count'
      )
    ])
  )
}

export function assertPointerDragWorkIsBounded(samples) {
  const repeatedQueryKinds = new Set([
    'resolveSourceRangeForHit',
    'sourceRangeToRenderedSelectionBoxes'
  ])
  samples.forEach((sample, index) => {
    assertRequestCountAtMost(
      sample,
      index,
      'resolveSourceRangeForHit',
      sample.dispatchedMoves + 1
    )
    assertRequestCountAtMost(
      sample,
      index,
      'sourceRangeToRenderedSelectionBoxes',
      sample.dispatchedMoves
    )
    for (const [queryKind, count] of Object.entries(sample.requestCounts)) {
      if (!repeatedQueryKinds.has(queryKind) && count > 1) {
        const matchingSamples = (sample.sidecarSamples ?? [])
          .filter((entry) => entry.queryKind === queryKind)
          .map((entry) => ({
            sequence: entry.sequence,
            sourceRevision: entry.sourceRevision,
            sourceOffset: entry.sourceOffset,
            documentTargetIntent: entry.documentTargetIntent,
            documentTargetDirection: entry.documentTargetDirection,
            documentTargetOffset: entry.documentTargetOffset,
            startedAtMs: entry.startedAtMs,
            completedAtMs: entry.completedAtMs,
            durationMs: entry.durationMs
          }))
        throw new Error(
          `Pointer drag sample ${index + 1} issued ${count} ${queryKind} ` +
          'requests; settled semantic inspection must run at most once' +
          (matchingSamples.length > 0
            ? `; samples=${JSON.stringify(matchingSamples)}`
            : '')
        )
      }
    }
  })
}

export function assertTextInputWorkIsBounded({
  pasteSamples,
  imeSamples
}) {
  pasteSamples.forEach((sample, index) => {
    assertRequestCountExactly(
      sample,
      index,
      'paste',
      'prepareContentPaste',
      1
    )
    assertRequestCountExactly(
      sample,
      index,
      'paste',
      'prepareMarkdownPaste',
      1
    )
    assertRequestCountExactly(
      sample,
      index,
      'paste',
      'compileToIncrementalSvgFrame',
      1
    )
  })
  imeSamples.forEach((sample, index) => {
    assertRequestCountExactly(
      sample,
      index,
      'IME preedit and commit',
      'compileToIncrementalSvgFrame',
      2
    )
  })
}

export function createMainSidecarMetrics(samples) {
  const samplesByQueryKind = new Map()
  for (const sample of samples) {
    const durations = samplesByQueryKind.get(sample.queryKind) ?? []
    durations.push(sample.durationMs)
    samplesByQueryKind.set(sample.queryKind, durations)
  }
  const queryMetrics = Object.fromEntries(
    [...samplesByQueryKind.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .flatMap(([queryKind, durations]) => [
        [
          `mainSidecar:${queryKind}`,
          createDurationSummary(durations)
        ],
        [
          `mainSidecarCount:${queryKind}`,
          createValueSummary([durations.length], 'count')
        ]
      ])
  )
  const samplesByRevision = new Map()
  for (const sample of samples) {
    const revisionSamples = samplesByRevision.get(sample.sourceRevision) ?? []
    revisionSamples.push(sample)
    samplesByRevision.set(sample.sourceRevision, revisionSamples)
  }
  const queryKinds = [...samplesByQueryKind.keys()].sort()
  const perRevisionMetrics = Object.fromEntries(
    queryKinds.map((queryKind) => [
      `mainSidecarRequestsPerRevision:${queryKind}`,
      createValueSummary(
        [...samplesByRevision.values()].map(
          (revisionSamples) =>
            revisionSamples.filter((sample) => sample.queryKind === queryKind).length
        ),
        'count'
      )
    ])
  )
  return {
    ...queryMetrics,
    ...perRevisionMetrics,
    mainSidecarPeakPendingRequests: createValueSummary(
      [readPeakPendingRequestCount(samples)],
      'count'
    )
  }
}

export function summarizePointerDragSidecarSamples(samples) {
  const requestCounts = summarizeSidecarRequestCounts(samples)
  const hitSamples = samples.filter(
    (sample) => sample.queryKind === 'resolveSourceRangeForHit'
  )
  return {
    sidecarSamples: samples,
    requestCounts,
    hitRequestCount: hitSamples.length,
    hitRequestSpanMs: readRequestSpanMs(hitSamples),
    peakPendingHitRequests: readPeakPendingRequestCount(hitSamples)
  }
}

export function summarizeSidecarRequestCounts(samples) {
  const requestCounts = {}
  for (const sample of samples) {
    requestCounts[sample.queryKind] = (requestCounts[sample.queryKind] ?? 0) + 1
  }
  return requestCounts
}

export function assertVisualLineNavigationUsed(samples) {
  const queryKind = 'documentTargetForVisualNavigation'
  const matchingSamples = samples.filter((sample) => sample.queryKind === queryKind)
  if (matchingSamples.some((sample) => sample.succeeded === true)) return
  throw new Error(
    'Slides arrow navigation completed without a successful visual-line sidecar query; ' +
    `observed=${matchingSamples.length}`
  )
}

export function drainSidecarPerformanceSamples(child) {
  const samples = readSidecarPerformanceSamples(child.readLog())
  child.clearLog()
  return samples
}

function assertRequestCountAtMost(sample, index, queryKind, maximum) {
  const count = sample.requestCounts[queryKind] ?? 0
  if (count <= maximum) return
  throw new Error(
    `Pointer drag sample ${index + 1} issued ${count} ${queryKind} requests; ` +
    `expected at most ${maximum} for ${sample.dispatchedMoves} dispatched moves`
  )
}

function assertRequestCountExactly(
  sample,
  index,
  actionName,
  queryKind,
  expected
) {
  const count = sample.requestCounts[queryKind] ?? 0
  if (count === expected) return
  const matchingSamples = (sample.sidecarSamples ?? [])
    .filter((entry) => entry.queryKind === queryKind)
    .map(({
      sequence,
      sourceRevision,
      full,
      hasDocumentTargetProbe,
      startedAtMs,
      completedAtMs,
      durationMs
    }) => ({
      sequence,
      sourceRevision,
      full,
      hasDocumentTargetProbe,
      startedAtMs,
      completedAtMs,
      durationMs
    }))
  throw new Error(
    `${actionName} sample ${index + 1} issued ${count} ${queryKind} requests; ` +
    `expected exactly ${expected}; samples=${JSON.stringify(matchingSamples)}; ` +
    `compileRequests=${JSON.stringify(sample.compileRequestSamples ?? [])}`
  )
}

function readPeakPendingRequestCount(samples) {
  const events = samples.flatMap((sample) => [
    { time: sample.startedAtMs, delta: 1 },
    { time: sample.completedAtMs, delta: -1 }
  ]).sort((left, right) => left.time - right.time || left.delta - right.delta)
  let pending = 0
  let peak = 0
  for (const event of events) {
    pending += event.delta
    peak = Math.max(peak, pending)
  }
  return peak
}

function readRequestSpanMs(samples) {
  if (samples.length === 0) return 0
  return Math.max(...samples.map((sample) => sample.completedAtMs)) -
    Math.min(...samples.map((sample) => sample.startedAtMs))
}

function readSidecarPerformanceSamples(log) {
  return log
    .split('\n')
    .flatMap((line) => {
      const markerIndex = line.indexOf(SIDECAR_PERFORMANCE_PREFIX)
      if (markerIndex < 0) return []
      return [
        JSON.parse(line.slice(markerIndex + SIDECAR_PERFORMANCE_PREFIX.length))
      ]
    })
}
