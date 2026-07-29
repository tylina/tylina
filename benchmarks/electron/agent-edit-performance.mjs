import { posix, relative, sep } from 'node:path'

import {
  createDurationSummary,
  createValueSummary
} from '../lib/statistics.mjs'
import {
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import {
  dispatchKeyBurst,
  dispatchPrintableTextBurst,
  measureKeyboardSelection,
  measureSourceEdit
} from './source-interactions.mjs'
import {
  measureDocumentImeComposition,
  restoreDocumentAfterIme
} from './text-input-scenarios.mjs'

const BACKSPACE_KEY = {
  key: 'Backspace',
  code: 'Backspace',
  windowsVirtualKeyCode: 8
}
const PERFORMANCE_AGENT_ID = 'configured-performance'
const MODE_ORDER = [
  'closed',
  'visibleIdle',
  'visibleStreaming',
  'hiddenStreaming',
  'visibleLongTranscript'
]
const MODE_TRACE_LABELS = {
  closed: 'closed',
  visibleIdle: 'visible-idle',
  visibleStreaming: 'visible-streaming',
  hiddenStreaming: 'hidden-streaming',
  visibleLongTranscript: 'visible-long-transcript'
}

export async function measureAgentEditPerformance({
  client,
  focusEditTarget,
  sampleCount
}) {
  const modes = {}
  modes.closed = await measureMode({
    client,
    focusEditTarget,
    sampleCount,
    mode: 'closed'
  })

  await openPerformanceAgent(client)
  modes.visibleIdle = await measureMode({
    client,
    focusEditTarget,
    sampleCount,
    mode: 'visibleIdle'
  })

  await startPerformanceStream(client)
  modes.visibleStreaming = await measureMode({
    client,
    focusEditTarget,
    sampleCount,
    mode: 'visibleStreaming',
    requireStreaming: true
  })

  await hidePerformanceAgent(client)
  modes.hiddenStreaming = await measureMode({
    client,
    focusEditTarget,
    sampleCount,
    mode: 'hiddenStreaming',
    requireStreaming: true
  })

  await reopenAndStopPerformanceAgent(client)
  const transcript = await readTranscriptDimensions(client)
  assertLongTranscriptDimensions(transcript)
  modes.visibleLongTranscript = await measureMode({
    client,
    focusEditTarget,
    sampleCount,
    mode: 'visibleLongTranscript'
  })
  return { modes, transcript }
}

export function createAgentEditPerformanceResult({
  fixture,
  browserVersion,
  dimensions,
  measurement,
  traceMetrics = {},
  tracePath,
  environment
}) {
  return {
    schemaVersion: 1,
    suite: 'electron',
    variant:
      `electron-${environment.electronMode}-release-sidecar-agent-edit-ab`,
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
    transcript: measurement.transcript,
    metrics: {
      ...Object.fromEntries(
        MODE_ORDER.flatMap((mode) =>
          createModeMetrics(mode, measurement.modes[mode])
        )
      ),
      ...traceMetrics
    }
  }
}

export function formatAgentEditPerformanceSummary(result) {
  const baseline =
    result.metrics.closedBurstInputFinalCanonicalAccept
  const lines = [
    '',
    `${result.fixtureName} (${result.fixture}, Agent edit A/B)`,
    `transcriptSourceCharacters=${result.transcript.sourceCharacters}, ` +
      `renderedCharacters=${result.transcript.characters}, ` +
      `transcriptElements=${result.transcript.elements}`
  ]
  for (const mode of MODE_ORDER) {
    const canonical =
      result.metrics[`${mode}BurstInputFinalCanonicalAccept`]
    const preview = result.metrics[`${mode}BurstInputPreview`]
    const selection = result.metrics[`${mode}SelectionBoxes`]
    lines.push(
      `${mode}: canonical p50=${formatMs(canonical.p50)}, ` +
      `p95=${formatMs(canonical.p95)} ` +
      `(${formatPercentDelta(canonical.p50, baseline.p50)} p50); ` +
      `preview p50=${formatMs(preview.p50)}, p95=${formatMs(preview.p95)}; ` +
      `selection p50=${formatMs(selection.p50)}, p95=${formatMs(selection.p95)}`
    )
  }
  const lateStaleMaximum = Math.max(
    ...MODE_ORDER.map(
      (mode) =>
        result.metrics[`${mode}LateStalePreviewStateEvents`].max
    )
  )
  lines.push(
    'correctness: ' +
    `lateStalePreviewMax=${lateStaleMaximum}, ` +
    'burstRevisionDelta=4, IME preedit canonical delta=0'
  )
  return lines
}

async function measureMode({
  client,
  focusEditTarget,
  sampleCount,
  mode,
  requireStreaming = false
}) {
  await focusEditTarget()
  const expectedUserMessageCount = mode === 'closed'
    ? null
    : await readUserMessageCount(client)
  const traceMode = MODE_TRACE_LABELS[mode]
  if (!traceMode) throw new Error(`Missing Agent trace label for mode ${mode}`)
  const burstInsert = []
  const burstRemove = []
  const selection = []
  const ime = []
  for (let index = 0; index < sampleCount; index += 1) {
    console.log(`[electron:agent-edit] ${mode} ${index + 1}/${sampleCount}`)
    if (requireStreaming) await assertStreamIsRunning(client)
    burstInsert.push(await measureSourceEdit(
      client,
      () => dispatchPrintableTextBurst(client, 'perf'),
      {
        expectedCaretDelta: 4,
        expectedRevisionDelta: 4,
        traceLabel: `agent-ab-${traceMode}-burst-input`
      }
    ))
    burstRemove.push(await measureSourceEdit(
      client,
      () => dispatchKeyBurst(client, BACKSPACE_KEY, 4),
      {
        expectedCaretDelta: -4,
        expectedRevisionDelta: 4,
        traceLabel: `agent-ab-${traceMode}-burst-backspace`
      }
    ))
    selection.push(await measureKeyboardSelection(client, {
      onSelectionReady: expectedUserMessageCount === null
        ? undefined
        : () => assertAutomaticSelectionContext(
            client,
            expectedUserMessageCount
          )
    }))
    if (expectedUserMessageCount !== null) {
      await assertAutomaticSelectionContextCleared(client)
    }
    await focusEditTarget()
    const measuredIme = await measureDocumentImeComposition(client)
    ime.push(measuredIme)
    await restoreDocumentAfterIme(client, measuredIme.text)
  }
  return { burstInsert, burstRemove, selection, ime }
}

async function readUserMessageCount(client) {
  return evaluateCdp(
    client,
    `document.querySelectorAll(
      '.workspaceAgentMessage[data-role="user"]'
    ).length`
  )
}

async function assertAutomaticSelectionContext(
  client,
  expectedUserMessageCount
) {
  await waitForCdpValue(
    client,
    `(() => {
      const context = document.querySelector(
        '.workspaceAgentComposerContext[data-kind="selection"]'
      )
      const remove = context?.querySelector('button')
      const prompt = document.querySelector(
        '.workspaceAgentComposer textarea'
      )
      const userMessages = document.querySelectorAll(
        '.workspaceAgentMessage[data-role="user"]'
      )
      return Boolean(
        context &&
        remove instanceof HTMLButtonElement &&
        prompt instanceof HTMLTextAreaElement &&
        prompt.value === '' &&
        userMessages.length === ${expectedUserMessageCount}
      )
    })()`,
    {
      timeoutMs: 3_000,
      description: 'the removable automatic Agent selection context'
    }
  )
}

async function assertAutomaticSelectionContextCleared(client) {
  await waitForCdpValue(
    client,
    `!document.querySelector(
      '.workspaceAgentComposerContext[data-kind="selection"]'
    )`,
    {
      timeoutMs: 3_000,
      description: 'the collapsed automatic Agent selection context'
    }
  ).catch(async (error) => {
    const diagnostic = await evaluateCdp(client, `(() => ({
      contexts: [...document.querySelectorAll(
        '.workspaceAgentComposerContext'
      )].map((context) => ({
        kind: context.getAttribute('data-kind'),
        text: context.textContent
      })),
      recentRanges: window.__tylinaBenchmark.events.slice(-12).map(
        ({ detail }) => ({
          sourceRevision: detail.sourceRevision,
          start: detail.selectedSourceRange?.start.offset ?? null,
          end: detail.selectedSourceRange?.end.offset ?? null
        })
      )
    }))()`)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n` +
      `Agent selection context trace:\n${JSON.stringify(diagnostic, null, 2)}`
    )
  })
}

async function openPerformanceAgent(client) {
  await evaluateCdp(client, `(() => {
    localStorage.setItem(
      'tylina.workspaceAgent.preferredAgentId',
      ${JSON.stringify(PERFORMANCE_AGENT_ID)}
    )
    window.dispatchEvent(
      new Event('tylina:workspace-agent:preferred-agent-change')
    )
    const button = document.querySelector('.agentButton')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Agent titlebar button')
    }
    button.click()
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const frame = document.querySelector('.workspaceAgentDockFrame')
      const prompt = frame?.querySelector('.workspaceAgentComposer textarea')
      return Boolean(
        frame?.dataset.visible === 'true' &&
        frame.dataset.status === 'ready' &&
        prompt instanceof HTMLTextAreaElement &&
        !prompt.disabled
      )
    })()`,
    {
      timeoutMs: 20_000,
      description: 'the idle performance Agent session'
    }
  )
}

async function startPerformanceStream(client) {
  await evaluateCdp(client, `(() => {
    const prompt = document.querySelector(
      '.workspaceAgentComposer textarea'
    )
    if (!(prompt instanceof HTMLTextAreaElement)) {
      throw new Error('Missing performance Agent composer')
    }
    prompt.focus()
  })()`)
  await client.send('Input.insertText', { text: 'stream' })
  await waitForCdpValue(
    client,
    `document.querySelector('.workspaceAgentComposer textarea')
      ?.value === 'stream'`,
    { timeoutMs: 3_000, description: 'the performance Agent prompt' }
  )
  await evaluateCdp(client, `(() => {
    const button = document.querySelector('.workspaceAgentSend')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing performance Agent send button')
    }
    button.click()
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const frame = document.querySelector('.workspaceAgentDockFrame')
      const markdown = document.querySelector(
        '.workspaceAgentMessage[data-role="agent"] .workspaceAgentMarkdown'
      )
      return Boolean(
        frame?.dataset.status === 'running' &&
        markdown?.textContent?.includes('STREAM-START') &&
        Number(markdown.dataset.sourceLength ?? 0) >= 30_000
      )
    })()`,
    {
      timeoutMs: 20_000,
      description: 'a long, actively streaming Agent transcript'
    }
  )
}

async function hidePerformanceAgent(client) {
  await evaluateCdp(client, `(() => {
    const buttons = document.querySelectorAll(
      '.workspaceAgentDockActions .workspaceAgentDockAction'
    )
    const button = buttons.item(buttons.length - 1)
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Agent hide button')
    }
    button.click()
  })()`)
  await waitForCdpValue(
    client,
    `document.querySelector('.workspaceAgentDockFrame')
      ?.dataset.visible === 'false'`,
    { timeoutMs: 3_000, description: 'the background Agent dock' }
  )
}

async function reopenAndStopPerformanceAgent(client) {
  await evaluateCdp(client, `(() => {
    const button = document.querySelector('.agentButton')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Agent titlebar button while streaming')
    }
    button.click()
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const frame = document.querySelector('.workspaceAgentDockFrame')
      return frame?.dataset.visible === 'true' &&
        frame.dataset.status === 'running'
    })()`,
    { timeoutMs: 5_000, description: 'the visible streaming Agent dock' }
  )
  await evaluateCdp(client, `(() => {
    const button = document.querySelector('.workspaceAgentSend')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Agent stop button')
    }
    button.click()
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const frame = document.querySelector('.workspaceAgentDockFrame')
      const markdown = document.querySelector(
        '.workspaceAgentMessage[data-role="agent"] .workspaceAgentMarkdown'
      )
      return frame?.dataset.status === 'ready' &&
        markdown?.textContent?.includes('STREAM-END')
    })()`,
    {
      timeoutMs: 10_000,
      description: 'the settled long Agent transcript'
    }
  )
}

async function assertStreamIsRunning(client) {
  await waitForCdpValue(
    client,
    `document.querySelector('.workspaceAgentDockFrame')
      ?.dataset.status === 'running'`,
    {
      timeoutMs: 3_000,
      description: 'the Agent stream during Document measurement'
    }
  )
}

function readTranscriptDimensions(client) {
  return evaluateCdp(client, `(() => {
    const transcript = document.querySelector('.workspaceAgentTranscript')
    const markdown = transcript?.querySelector(
      '.workspaceAgentMessage[data-role="agent"] .workspaceAgentMarkdown'
    )
    return {
      sourceCharacters: Number(markdown?.dataset.sourceLength ?? 0),
      characters: markdown?.textContent?.length ?? 0,
      elements: markdown?.querySelectorAll('*').length ?? 0,
      truncated: markdown?.dataset.truncated === 'true',
      omissionNotices:
        markdown?.querySelectorAll('.workspaceAgentMarkdownOmission').length ??
        0,
      messages:
        transcript?.querySelectorAll('.workspaceAgentMessage').length ?? 0,
      scrollHeight: transcript?.scrollHeight ?? 0,
      clientHeight: transcript?.clientHeight ?? 0,
      bottomDistance: transcript
        ? Math.max(
            0,
            transcript.scrollHeight -
              transcript.scrollTop -
              transcript.clientHeight
          )
        : null
    }
  })()`)
}

function assertLongTranscriptDimensions(transcript) {
  if (
    transcript.sourceCharacters < 30_000 ||
    transcript.characters >= transcript.sourceCharacters ||
    transcript.elements === 0 ||
    !transcript.truncated ||
    transcript.omissionNotices !== 1 ||
    transcript.scrollHeight <= transcript.clientHeight ||
    transcript.bottomDistance === null ||
    transcript.bottomDistance > 2
  ) {
    throw new Error(
      `Unexpected long Agent transcript: ${JSON.stringify(transcript)}`
    )
  }
}

function createModeMetrics(mode, samples) {
  const imeDraft = samples.ime.map((sample) => sample.draft)
  const imeCommit = samples.ime.map((sample) => sample.commit)
  return [
    metric(
      `${mode}BurstInputFinalCanonicalAccept`,
      samples.burstInsert,
      'finalCanonicalAcceptMs'
    ),
    metric(
      `${mode}BurstInputPreview`,
      samples.burstInsert,
      'previewMs'
    ),
    metric(
      `${mode}BurstBackspaceFinalCanonicalAccept`,
      samples.burstRemove,
      'finalCanonicalAcceptMs'
    ),
    metric(
      `${mode}BurstBackspacePreview`,
      samples.burstRemove,
      'previewMs'
    ),
    metric(`${mode}SelectionRange`, samples.selection, 'rangeMs'),
    metric(`${mode}SelectionBoxes`, samples.selection, 'boxesMs'),
    metric(`${mode}ImePreeditPreview`, imeDraft, 'previewMs'),
    metric(`${mode}ImeCommitPreview`, imeCommit, 'previewMs'),
    [
      `${mode}BurstInputRevisionDelta`,
      createValueSummary(
        samples.burstInsert.map(
          (sample) => sample.finalRevision - sample.baseRevision
        ),
        'count'
      )
    ],
    [
      `${mode}ImePreeditCanonicalRevisionDelta`,
      createValueSummary(
        imeDraft.map(
          (sample) => sample.finalRevision - sample.baseRevision
        ),
        'count'
      )
    ],
    [
      `${mode}LateStalePreviewStateEvents`,
      createValueSummary(
        [
          ...samples.burstInsert,
          ...samples.burstRemove,
          ...imeDraft,
          ...imeCommit
        ].map((sample) => sample.lateStalePreviewStateEvents),
        'count'
      )
    ]
  ]
}

function metric(name, samples, field) {
  return [
    name,
    createDurationSummary(samples.map((sample) => sample[field]))
  ]
}

function formatMs(value) {
  return `${value.toFixed(1)}ms`
}

function formatPercentDelta(value, baseline) {
  if (baseline === 0) return 'n/a'
  const percentage = ((value - baseline) / baseline) * 100
  return `${percentage >= 0 ? '+' : ''}${percentage.toFixed(1)}%`
}
