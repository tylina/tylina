import { performance } from 'node:perf_hooks'
import { readFile } from 'node:fs/promises'

import { createDurationSummary } from '../lib/statistics.mjs'
import {
  assertDocumentInteractionFeedback,
  readDocumentInteractionFeedback,
  waitForDocumentInteractionFeedback
} from './document-interaction-feedback.mjs'
import { focusFixtureEditTarget } from './edit-target.mjs'
import { dispatchKey } from './source-interactions.mjs'

const KEYS = Object.freeze({
  left: key('ArrowLeft', 37),
  up: key('ArrowUp', 38),
  right: key('ArrowRight', 39),
  down: key('ArrowDown', 40),
  backspace: key('Backspace', 8),
  undo: key('z', 90, process.platform === 'darwin' ? 4 : 2, 'KeyZ')
})

export async function runDocumentNavigationTraversals({
  client,
  workspaceRootPath,
  mainFilePath,
  source,
  startMarker,
  endMarker,
  phases
}) {
  const startOffset = uniqueOffset(source, startMarker)
  const endOffset = uniqueOffset(source, endMarker)
  if (startOffset >= endOffset) {
    throw new Error('Traversal start marker must precede its end marker')
  }
  const originalSource = await readFile(mainFilePath, 'utf8')
  const results = []
  for (const phase of phases) {
    const forward = phase === 'right' || phase === 'down'
    const marker = forward ? startMarker : endMarker
    const markerOffset = forward ? startOffset : endOffset
    await focusFixtureEditTarget(client, {
      markerOffset,
      markerLength: marker.length,
      workspaceRootPath,
      mainFilePath,
      source
    })
    const goalStart = forward ? endOffset : startOffset
    const goalEnd = forward ? endOffset + endMarker.length : startOffset + startMarker.length
    results.push(phase === 'backspace'
      ? await traverseReversibleBackspaceToGoal({
          client,
          source,
          mainFilePath,
          goalStart,
          goalEnd
        })
      : await traverseToGoal({ client, phase, source, goalStart, goalEnd }))
    if (await readFile(mainFilePath, 'utf8') !== originalSource) {
      throw new Error(`${phase} traversal changed canonical Typst source`)
    }
  }
  return results
}

async function traverseReversibleBackspaceToGoal({
  client,
  source,
  mainFilePath,
  goalStart,
  goalEnd
}) {
  const maximumSteps = source.length * 3 + 1_024
  const recentStates = []
  const durations = []
  const feedbackSurfaces = new Set()
  let state = await readDocumentInteractionFeedback(client)
  assertDocumentInteractionFeedback(state, 'backspace traversal start')
  feedbackSurfaces.add(state.feedbackSurface)
  let frontier = state.selectedRange[0]
  let stepsWithoutFrontierProgress = 0
  let permittedStagnation = 48
  let canonicalBackspaces = 0
  let draftBackspaces = 0
  let navigationBackspaces = 0
  let safetyLensBackspaces = 0

  for (let step = 0; step < maximumSteps; step += 1) {
    if (reachedGoal(state.selectedRange, {
      forward: false,
      goalStart,
      goalEnd
    })) {
      return {
        phase: 'backspace',
        steps: step,
        canonicalBackspaces,
        draftBackspaces,
        navigationBackspaces,
        safetyLensBackspaces,
        undoCount: canonicalBackspaces + draftBackspaces,
        finalRange: state.selectedRange,
        finalPageIndex: state.primaryPageIndex,
        feedbackSurfaces: [...feedbackSurfaces],
        feedbackLatency: createDurationSummary(durations)
      }
    }

    const startedAt = performance.now()
    const before = state
    const beforeSource = await readFile(mainFilePath, 'utf8')
    await dispatchKey(client, KEYS.backspace)
    let outcome
    try {
      outcome = await waitForBackspaceOutcome(client, {
        before,
        beforeSource,
        mainFilePath,
        description: `backspace traversal step ${step + 1}`
      })
      await assertNoCompileFailureSince(client, before.eventCount, 'backspace', step)
      if (outcome.kind === 'canonical' || outcome.kind === 'draft') {
        if (outcome.kind === 'canonical') canonicalBackspaces += 1
        else draftBackspaces += 1
        const restored = await restoreBackspaceWithOneUndo(client, {
          applied: outcome,
          before,
          originalSource: beforeSource,
          mainFilePath,
          description: `backspace traversal step ${step + 1}`
        })
        state = await moveLeftAfterRestoredBackspace(client, before, restored, step)
      } else if (outcome.kind === 'safety-lens') {
        draftBackspaces += 1
        safetyLensBackspaces += 1
        state = await exerciseSafetyLensBackspace({
          client,
          opened: outcome.state,
          originalSource: beforeSource,
          mainFilePath,
          step
        })
      } else {
        navigationBackspaces += 1
        state = outcome.state
      }
    } catch (error) {
      throw traversalFailure({
        phase: 'backspace',
        step,
        state,
        recentStates,
        message: error instanceof Error ? error.message : String(error)
      })
    }
    durations.push(performance.now() - startedAt)
    assertDocumentInteractionFeedback(state, `backspace traversal step ${step + 1}`)
    feedbackSurfaces.add(state.feedbackSurface)

    const targetSpan = Math.max(0, state.selectedRange[1] - state.selectedRange[0])
    const nextStagnationAllowance = Math.min(1_024, Math.max(48, targetSpan + 24))
    const nextFrontier = Math.min(frontier, state.selectedRange[0])
    if (nextFrontier === frontier) {
      stepsWithoutFrontierProgress += 1
      permittedStagnation = Math.max(permittedStagnation, nextStagnationAllowance)
    } else {
      frontier = nextFrontier
      stepsWithoutFrontierProgress = 0
      permittedStagnation = nextStagnationAllowance
    }
    recentStates.push(compactState(state, step + 1))
    if (recentStates.length > 48) recentStates.shift()
    if (stepsWithoutFrontierProgress > permittedStagnation) {
      throw traversalFailure({
        phase: 'backspace',
        step,
        state,
        recentStates,
        message:
          `source frontier ${frontier} did not advance for ` +
          `${stepsWithoutFrontierProgress} steps`
      })
    }
  }

  throw traversalFailure({
    phase: 'backspace',
    step: maximumSteps,
    state,
    recentStates,
    message: `exceeded ${maximumSteps} steps before reaching the goal marker`
  })
}

async function waitForBackspaceOutcome(client, {
  before,
  beforeSource,
  mainFilePath,
  description
}) {
  const deadline = Date.now() + 15_000
  let lastState = before
  let lastSource = beforeSource
  let stableSignature = null
  let stableSince = 0
  while (Date.now() < deadline) {
    lastState = await readDocumentInteractionFeedback(client)
    lastSource = await readFile(mainFilePath, 'utf8')
    const canonical =
      lastSource !== beforeSource &&
      lastState.sourceRevision > before.sourceRevision &&
      isSettledSuccessfulFeedback(lastState)
    const navigation =
      lastSource === beforeSource &&
      lastState.sourceRevision === before.sourceRevision &&
      lastState.eventCount > before.eventCount &&
      lastState.logicalSignature !== before.logicalSignature &&
      isSettledSuccessfulFeedback(lastState)
    const draft =
      lastSource === beforeSource &&
      lastState.sourceRevision === before.sourceRevision &&
      lastState.eventCount > before.eventCount &&
      lastState.compileInputVariant === 'source-lens' &&
      lastState.lensValueLength !== null &&
      lastState.lensValueLength !== before.lensValueLength &&
      isSettledSuccessfulFeedback(lastState)
    const safetyLens =
      lastSource === beforeSource &&
      lastState.sourceRevision === before.sourceRevision &&
      before.feedbackSurface !== 'lens' &&
      lastState.lensVisible &&
      lastState.lensFocused &&
      lastState.lensValueLength !== null
    const kind = canonical
      ? 'canonical'
      : draft
        ? 'draft'
        : safetyLens
          ? 'safety-lens'
          : navigation
            ? 'navigation'
            : null
    if (kind) {
      const signature = stableBackspaceSignature(kind, lastState, lastSource)
      if (signature !== stableSignature) {
        stableSignature = signature
        stableSince = Date.now()
      } else if (Date.now() - stableSince >= 250) {
        return kind === 'canonical'
          ? { kind, state: lastState, source: lastSource }
          : { kind, state: lastState }
      }
    } else {
      stableSignature = null
      stableSince = 0
    }
    await delay(20)
  }
  throw new Error(
    `${description} produced neither a canonical edit nor new feedback: ` +
    JSON.stringify({ lastState, sourceChanged: lastSource !== beforeSource })
  )
}

async function exerciseSafetyLensBackspace({
  client,
  opened,
  originalSource,
  mainFilePath,
  step
}) {
  const originalLensLength = opened.lensValueLength
  if (originalLensLength === null) {
    throw new Error('Safety Lens opened without an editable source value')
  }

  await dispatchKey(client, KEYS.backspace)
  const edited = await waitForLensState(client, {
    description: `safety Lens backspace step ${step + 1}`,
    predicate: (state) =>
      state.lensVisible &&
      state.lensFocused &&
      state.lensValueLength !== null &&
      state.lensValueLength !== originalLensLength
  })
  if (await readFile(mainFilePath, 'utf8') !== originalSource) {
    throw new Error('Safety Lens Backspace changed canonical source')
  }
  await assertNoCanonicalCompileFailureSince(
    client,
    opened.eventCount,
    'safety Lens backspace',
    step
  )

  await dispatchKey(client, KEYS.undo)
  await waitForLensState(client, {
    description: `safety Lens Undo step ${step + 1}`,
    predicate: (state) =>
      state.lensVisible &&
      state.lensFocused &&
      state.lensValueLength === originalLensLength
  })
  if (await readFile(mainFilePath, 'utf8') !== originalSource) {
    throw new Error('Safety Lens Undo changed canonical source')
  }

  const closed = await exitSafetyLensTowardLeft(client, {
    maximumSteps: originalLensLength + 4,
    description: `safety Lens left exit step ${step + 1}`
  })
  await assertNoCanonicalCompileFailureSince(
    client,
    edited.eventCount,
    'safety Lens left exit',
    step
  )
  return closed
}

async function exitSafetyLensTowardLeft(client, {
  maximumSteps,
  description
}) {
  let lastState = await readDocumentInteractionFeedback(client)
  for (let step = 0; step < maximumSteps; step += 1) {
    await dispatchKey(client, KEYS.left)
    await delay(20)
    lastState = await readDocumentInteractionFeedback(client)
    if (!lastState.lensVisible) {
      return waitForLensState(client, {
        description,
        predicate: (state) =>
          !state.lensVisible &&
          state.feedbackSurface === 'document' &&
          isSettledSuccessfulFeedback(state)
      })
    }
  }
  throw new Error(
    `${description} did not leave the Lens after ${maximumSteps} ArrowLeft keys: ` +
    JSON.stringify(lastState)
  )
}

async function waitForLensState(client, { description, predicate }) {
  const deadline = Date.now() + 15_000
  let lastState = null
  while (Date.now() < deadline) {
    lastState = await readDocumentInteractionFeedback(client)
    if (predicate(lastState)) return lastState
    await delay(20)
  }
  throw new Error(`${description} did not settle: ${JSON.stringify(lastState)}`)
}

async function restoreBackspaceWithOneUndo(client, {
  applied,
  before,
  originalSource,
  mainFilePath,
  description
}) {
  await dispatchKey(client, KEYS.undo)
  const deadline = Date.now() + 15_000
  let lastState = applied.state
  let lastSource = applied.source
  let stableSignature = null
  let stableSince = 0
  while (Date.now() < deadline) {
    lastState = await readDocumentInteractionFeedback(client)
    lastSource = await readFile(mainFilePath, 'utf8')
    const canonicalRestored = applied.kind === 'canonical' &&
      lastSource === originalSource &&
      lastState.sourceRevision > applied.state.sourceRevision &&
      isSettledSuccessfulFeedback(lastState)
    const draftRestored = applied.kind === 'draft' &&
      lastSource === originalSource &&
      lastState.sourceRevision === applied.state.sourceRevision &&
      lastState.eventCount > applied.state.eventCount &&
      lastState.lensValueLength === before.lensValueLength &&
      isSettledSuccessfulFeedback(lastState)
    if (canonicalRestored || draftRestored) {
      const signature = stableBackspaceSignature('undo', lastState, lastSource)
      if (signature !== stableSignature) {
        stableSignature = signature
        stableSince = Date.now()
      } else if (Date.now() - stableSince >= 250) {
        await assertNoCompileFailureSince(
          client,
          applied.state.eventCount,
          'backspace Undo',
          0
        )
        return lastState
      }
    } else {
      stableSignature = null
      stableSince = 0
    }
    await delay(20)
  }
  throw new Error(
    `${description} was not restored by exactly one Undo: ` +
    JSON.stringify({ lastState, sourceRestored: lastSource === originalSource })
  )
}

async function moveLeftAfterRestoredBackspace(client, before, restored, step) {
  await dispatchKey(client, KEYS.left)
  return waitForDocumentInteractionFeedback(client, {
    ...(restored.feedbackSurface === 'lens' || restored.feedbackSurface === 'preamble'
      ? {
          previousSignature: restored.signature,
          previousFeedbackSurface: restored.feedbackSurface,
          previousOwnedSurfaceRange: restored.selectedRange
        }
      : {
          afterEventCount: restored.eventCount,
          previousSignature: restored.signature,
          previousSelectedRange: restored.selectedRange,
          previousLogicalSignature: restored.logicalSignature
        }),
    requireSettledPreview: true,
    timeoutMs: 5_000,
    description:
      `left move after reversible backspace step ${step + 1} ` +
      `from ${JSON.stringify(before.selectedRange)}`
  })
}

function stableBackspaceSignature(kind, state, source) {
  return [
    kind,
    state.sourceRevision,
    state.previewSourceRevision,
    state.compileInputVariant,
    state.logicalSignature,
    state.lensValueLength,
    source
  ].join('\u001f')
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function isSettledSuccessfulFeedback(state) {
  return Boolean(
    state.compileStatus === 'success' &&
    !state.compileError &&
    state.feedbackVisible &&
    state.feedbackOwned &&
    state.previewSourceRevision ===
      state.sourceRevision + (state.compileInputVariant === 'canonical' ? 0 : 1)
  )
}

async function traverseToGoal({
  client,
  phase,
  source,
  goalStart,
  goalEnd
}) {
  const forward = phase === 'right' || phase === 'down'
  const maximumSteps = source.length * 3 + 1_024
  const recentStates = []
  const durations = []
  const feedbackSurfaces = new Set()
  let state = await readDocumentInteractionFeedback(client)
  assertDocumentInteractionFeedback(state, `${phase} traversal start`)
  feedbackSurfaces.add(state.feedbackSurface)
  let frontier = forward ? state.selectedRange[1] : state.selectedRange[0]
  let stepsWithoutFrontierProgress = 0
  let permittedStagnation = 48

  for (let step = 0; step < maximumSteps; step += 1) {
    if (reachedGoal(state.selectedRange, { forward, goalStart, goalEnd })) {
      return {
        phase,
        steps: step,
        finalRange: state.selectedRange,
        finalPageIndex: state.primaryPageIndex,
        feedbackSurfaces: [...feedbackSurfaces],
        feedbackLatency: createDurationSummary(durations)
      }
    }

    const beforeEventCount = state.eventCount
    const startedAt = performance.now()
    await dispatchKey(client, KEYS[phase])
    let after
    try {
      after = await waitForDocumentInteractionFeedback(client, {
        ...(state.feedbackSurface === 'lens' || state.feedbackSurface === 'preamble'
          ? {
              previousSignature: state.signature,
              previousFeedbackSurface: state.feedbackSurface,
              previousOwnedSurfaceRange: state.selectedRange
            }
          : {
              afterEventCount: beforeEventCount,
              previousSignature: state.signature,
              previousSelectedRange: state.selectedRange,
              previousLogicalSignature: state.logicalSignature
            }),
        requireSettledPreview: true,
        timeoutMs: 5_000,
        description: `${phase} traversal step ${step + 1}`
      })
    } catch (error) {
      throw traversalFailure({
        phase,
        step,
        state,
        recentStates,
        message: error instanceof Error ? error.message : String(error)
      })
    }
    durations.push(performance.now() - startedAt)
    assertDocumentInteractionFeedback(after, `${phase} traversal step ${step + 1}`)
    feedbackSurfaces.add(after.feedbackSurface)
    await assertNoCompileFailureSince(client, beforeEventCount, phase, step)

    const targetSpan = Math.max(0, after.selectedRange[1] - after.selectedRange[0])
    const nextStagnationAllowance = phase === 'left' || phase === 'right'
      ? Math.min(1_024, Math.max(48, targetSpan + 24))
      : 48
    const nextFrontier = forward
      ? Math.max(frontier, after.selectedRange[1])
      : Math.min(frontier, after.selectedRange[0])
    if (nextFrontier === frontier) {
      stepsWithoutFrontierProgress += 1
      permittedStagnation = Math.max(
        permittedStagnation,
        nextStagnationAllowance
      )
    } else {
      frontier = nextFrontier
      stepsWithoutFrontierProgress = 0
      permittedStagnation = nextStagnationAllowance
    }
    recentStates.push(compactState(after, step + 1))
    if (recentStates.length > 48) recentStates.shift()

    if (stepsWithoutFrontierProgress > permittedStagnation) {
      throw traversalFailure({
        phase,
        step,
        state: after,
        recentStates,
        message:
          `source frontier ${frontier} did not advance for ` +
          `${stepsWithoutFrontierProgress} steps`
      })
    }
    state = after
  }

  throw traversalFailure({
    phase,
    step: maximumSteps,
    state,
    recentStates,
    message: `exceeded ${maximumSteps} steps before reaching the goal marker`
  })
}

async function assertNoCompileFailureSince(client, eventCount, phase, step) {
  const failure = await client.send('Runtime.evaluate', {
    expression: `(() => {
      const events = window.__tylinaBenchmark?.events ?? []
      for (let index = ${eventCount}; index < events.length; index += 1) {
        const detail = events[index]?.detail
        if (detail?.compileStatus === 'error' || detail?.compileError) {
          return {
            index,
            sourceRevision: detail.sourceRevision,
            compileError: detail.compileError ?? null
          }
        }
      }
      return null
    })()`,
    returnByValue: true
  })
  const value = failure.result?.value ?? null
  if (value) {
    throw new Error(
      `${phase} traversal step ${step + 1} exposed a compile failure: ` +
      JSON.stringify(value)
    )
  }
}

async function assertNoCanonicalCompileFailureSince(
  client,
  eventCount,
  phase,
  step
) {
  const failure = await client.send('Runtime.evaluate', {
    expression: `(() => {
      const events = window.__tylinaBenchmark?.events ?? []
      for (let index = ${eventCount}; index < events.length; index += 1) {
        const detail = events[index]?.detail
        if (
          detail?.compileInputVariant === 'canonical' &&
          (detail.compileStatus === 'error' || detail.compileError)
        ) {
          return {
            index,
            sourceRevision: detail.sourceRevision,
            compileError: detail.compileError ?? null
          }
        }
      }
      return null
    })()`,
    returnByValue: true
  })
  const value = failure.result?.value ?? null
  if (value) {
    throw new Error(
      `${phase} traversal step ${step + 1} exposed a canonical compile failure: ` +
      JSON.stringify(value)
    )
  }
}

function reachedGoal(range, { forward, goalStart, goalEnd }) {
  return forward ? range[1] >= goalStart : range[0] <= goalEnd
}

function compactState(state, step) {
  return {
    step,
    range: state.selectedRange,
    surface: state.feedbackSurface,
    pageIndex: state.primaryPageIndex,
    renderedPosition: state.primaryRenderedPosition,
    signature: state.signature
  }
}

function traversalFailure({ phase, step, state, recentStates, message }) {
  return new Error(
    `${phase} traversal first failed at step ${step + 1}: ${message}; ` +
    `shortest operation prefix=${JSON.stringify({ phase, length: step + 1 })}; ` +
    `state=${JSON.stringify(state)}; recent=${JSON.stringify(recentStates)}`
  )
}

function uniqueOffset(source, marker) {
  const first = source.indexOf(marker)
  const second = source.indexOf(marker, first + 1)
  if (first < 0 || second >= 0) {
    throw new Error(`Traversal marker must occur exactly once: ${marker}`)
  }
  return first
}

function key(keyValue, windowsVirtualKeyCode, modifiers = 0, code = keyValue) {
  return { key: keyValue, code, windowsVirtualKeyCode, modifiers }
}
