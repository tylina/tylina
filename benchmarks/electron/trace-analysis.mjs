import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

import { createDurationSummary } from '../lib/statistics.mjs'

const POINTER_MARK_PATTERN =
  /^tylina:pointer:(burst|single-move|paced):(\d+):(?:(\d+):(pointerdown|pointermove|pointerup):(start|end)|action:(start|settled))$/
const SOURCE_MARK_PATTERN =
  /^tylina:source:([a-z][a-z0-9-]*):(\d+):(?:stage:(first-canonical|final-canonical|preview|feedback)|action:(start|settled))$/

const TRACE_EVENT_NAMES = new Set([
  'AnimationFrame::Render',
  'AnimationFrame::StyleAndLayout',
  'EventDispatch',
  'FireAnimationFrame',
  'FunctionCall',
  'HitTest',
  'Layerize',
  'Layout',
  'Paint',
  'PrePaint',
  'TimerFire',
  'UpdateLayoutTree'
])

export function readPointerTraceMetrics(path) {
  const trace = JSON.parse(gunzipSync(readFileSync(path)))
  return createPointerTraceMetrics(trace.traceEvents ?? [])
}

export function readElectronTraceMetrics(path) {
  const trace = JSON.parse(gunzipSync(readFileSync(path)))
  const traceEvents = trace.traceEvents ?? []
  return {
    ...createPointerTraceMetrics(traceEvents),
    ...createSourceTraceMetrics(traceEvents)
  }
}

export function createPointerTraceMetrics(traceEvents) {
  const actions = collectPointerTraceActions(traceEvents)
  const eventsByThread = groupCompleteEventsByThread(traceEvents)
  const samplesByMetric = new Map()

  for (const action of actions.values()) {
    const threadEvents = eventsByThread.get(threadKey(action.pid, action.tid)) ?? []
    for (const [segmentName, segment] of Object.entries(createTraceSegments(action))) {
      if (!segment) continue
      const metricPrefix =
        `tracePointer${pascalCase(action.label)}${pascalCase(segmentName)}`
      appendMetricSample(
        samplesByMetric,
        `${metricPrefix}:window`,
        (segment.end - segment.start) / 1_000
      )
      for (
        const [eventName, durationMs] of
        sumTraceDurationsByName(threadEvents, segment.start, segment.end)
      ) {
        appendMetricSample(
          samplesByMetric,
          `${metricPrefix}:${eventName}`,
          durationMs
        )
      }
    }
  }

  return summarizeMetricSamples(samplesByMetric)
}

export function createSourceTraceMetrics(traceEvents) {
  const actions = collectSourceTraceActions(traceEvents)
  const eventsByThread = groupCompleteEventsByThread(traceEvents)
  const samplesByMetric = new Map()

  for (const action of actions.values()) {
    const threadEvents = eventsByThread.get(threadKey(action.pid, action.tid)) ?? []
    for (const [segmentName, segment] of Object.entries(createSourceTraceSegments(action))) {
      if (!segment) continue
      const metricPrefix =
        `traceSource${pascalCase(action.label)}${pascalCase(segmentName)}`
      appendMetricSample(
        samplesByMetric,
        `${metricPrefix}:window`,
        (segment.end - segment.start) / 1_000
      )
      for (
        const [eventName, durationMs] of
        sumTraceDurationsByName(threadEvents, segment.start, segment.end)
      ) {
        appendMetricSample(
          samplesByMetric,
          `${metricPrefix}:${eventName}`,
          durationMs
        )
      }
    }
  }

  return summarizeMetricSamples(samplesByMetric)
}

function collectPointerTraceActions(traceEvents) {
  const actions = new Map()
  for (const event of traceEvents) {
    const match = POINTER_MARK_PATTERN.exec(event.name ?? '')
    if (!match || (event.ph !== 'I' && event.ph !== 'R')) continue
    const [, label, actionId, eventId, pointerType, pointerPhase, actionPhase] = match
    const key = `${label}:${actionId}`
    const action = actions.get(key) ?? {
      label,
      pid: event.pid,
      tid: event.tid,
      pointerEvents: [],
      start: null,
      settled: null
    }
    if (action.pid !== event.pid || action.tid !== event.tid) {
      throw new Error(`Pointer trace action ${key} crossed renderer threads`)
    }
    if (actionPhase) {
      action[actionPhase] = event.ts
    } else {
      action.pointerEvents.push({
        eventId: Number(eventId),
        type: pointerType,
        phase: pointerPhase,
        ts: event.ts
      })
    }
    actions.set(key, action)
  }
  return actions
}

function collectSourceTraceActions(traceEvents) {
  const actions = new Map()
  for (const event of traceEvents) {
    const match = SOURCE_MARK_PATTERN.exec(event.name ?? '')
    if (!match || (event.ph !== 'I' && event.ph !== 'R')) continue
    const [, label, actionId, stage, actionPhase] = match
    const key = `${label}:${actionId}`
    const action = actions.get(key) ?? {
      label,
      pid: event.pid,
      tid: event.tid,
      start: null,
      settled: null,
      stages: {}
    }
    if (action.pid !== event.pid || action.tid !== event.tid) {
      throw new Error(`Source trace action ${key} crossed renderer threads`)
    }
    if (actionPhase) {
      action[actionPhase] = event.ts
    } else {
      action.stages[stage] = event.ts
    }
    actions.set(key, action)
  }
  return actions
}

function createTraceSegments(action) {
  const pointerDownEnd = action.pointerEvents.find(
    (event) => event.type === 'pointerdown' && event.phase === 'end'
  )
  const firstMoveStart = action.pointerEvents.find(
    (event) => event.type === 'pointermove' && event.phase === 'start'
  )
  const lastMoveEnd = action.pointerEvents.findLast(
    (event) => event.type === 'pointermove' && event.phase === 'end'
  )
  const pointerUpStart = action.pointerEvents.findLast(
    (event) => event.type === 'pointerup' && event.phase === 'start'
  )
  return {
    action: createTraceSegment(action.start, action.settled),
    pointerDownToFirstMove: createTraceSegment(
      pointerDownEnd?.ts,
      firstMoveStart?.ts
    ),
    lastMoveToPointerUp: createTraceSegment(
      lastMoveEnd?.ts,
      pointerUpStart?.ts
    )
  }
}

function createSourceTraceSegments(action) {
  return {
    action: createTraceSegment(action.start, action.settled),
    dispatchToFirstCanonical: createTraceSegment(
      action.start,
      action.stages['first-canonical']
    ),
    firstToFinalCanonical: createTraceSegment(
      action.stages['first-canonical'],
      action.stages['final-canonical']
    ),
    finalCanonicalToPreview: createTraceSegment(
      action.stages['final-canonical'],
      action.stages.preview
    ),
    previewToFeedback: createTraceSegment(
      action.stages.preview,
      action.stages.feedback
    )
  }
}

function createTraceSegment(start, end) {
  return Number.isFinite(start) && Number.isFinite(end) && end >= start
    ? { start, end }
    : null
}

function groupCompleteEventsByThread(traceEvents) {
  const eventsByThread = new Map()
  for (const event of traceEvents) {
    if (
      event.ph !== 'X' ||
      !Number.isFinite(event.ts) ||
      !Number.isFinite(event.dur) ||
      !TRACE_EVENT_NAMES.has(event.name)
    ) {
      continue
    }
    const key = threadKey(event.pid, event.tid)
    const events = eventsByThread.get(key) ?? []
    events.push(event)
    eventsByThread.set(key, events)
  }
  return eventsByThread
}

function sumTraceDurationsByName(events, start, end) {
  const durationByName = new Map()
  for (const event of events) {
    const overlapStart = Math.max(start, event.ts)
    const overlapEnd = Math.min(end, event.ts + event.dur)
    if (overlapEnd <= overlapStart) continue
    durationByName.set(
      event.name,
      (durationByName.get(event.name) ?? 0) + (overlapEnd - overlapStart) / 1_000
    )
  }
  return durationByName
}

function appendMetricSample(samplesByMetric, name, sample) {
  const samples = samplesByMetric.get(name) ?? []
  samples.push(sample)
  samplesByMetric.set(name, samples)
}

function summarizeMetricSamples(samplesByMetric) {
  return Object.fromEntries(
    [...samplesByMetric.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([name, samples]) => [name, createDurationSummary(samples)])
  )
}

function threadKey(pid, tid) {
  return `${pid}:${tid}`
}

function pascalCase(value) {
  return value
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('')
}
