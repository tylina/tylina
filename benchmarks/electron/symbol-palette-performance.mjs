import {
  createDurationSummary,
  createValueSummary
} from '../lib/statistics.mjs'
import {
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import { dispatchKey } from './source-interactions.mjs'

const EMPTY_SOURCE_SHA256 =
  'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

export async function measureSymbolPalettePerformance({
  client,
  sampleCount
}) {
  await prepareEmptyDraftInsertionTarget(client)
  const paletteOpenedAt = await openSymbolPalette(client)
  const paletteReadyAt = await evaluateCdp(client, 'performance.now()')
  const insertions = []

  for (let index = 0; index < sampleCount; index += 1) {
    const action = await evaluateCdp(client, `(() => {
      const benchmark = window.__tylinaBenchmark
      const latest = benchmark?.events.at(-1)?.detail
      const button = document.querySelector(
        '[data-testid="symbol-palette"] .symbolCell'
      )
      if (!latest?.selectedSourceRange) {
        throw new Error('Missing source selection before Symbol Picker insertion')
      }
      if (!(button instanceof HTMLButtonElement)) {
        throw new Error('Missing Symbol Picker result button')
      }
      const action = {
        startedAt: performance.now(),
        baseRevision: latest.sourceRevision,
        baseSelectionStart: latest.selectedSourceRange.start.offset,
        baseSelectionEnd: latest.selectedSourceRange.end.offset,
        symbol: button.title
      }
      window.__tylinaSymbolBenchmarkAction = action
      button.click()
      return action
    })()`)
    await waitForCdpValue(
      client,
      `window.__tylinaBenchmark.events.some(
        ({ detail }) => detail.sourceRevision >
          window.__tylinaSymbolBenchmarkAction.baseRevision
      )`,
      {
        timeoutMs: 5_000,
        description: `Symbol Picker insertion ${index + 1} to reach canonical source`
      }
    )
    await waitForCdpValue(
      client,
      `(() => {
        const action = window.__tylinaSymbolBenchmarkAction
        return window.__tylinaBenchmark.events.some(({ detail }) =>
          detail.sourceRevision === action.baseRevision + 1 &&
          detail.previewSourceRevision >= detail.sourceRevision &&
          detail.compileStatus === 'success'
        )
      })()`,
      {
        timeoutMs: 15_000,
        description: `Symbol Picker insertion ${index + 1} to compile`
      }
    )
    const sample = await evaluateCdp(client, `(() => {
      const action = window.__tylinaSymbolBenchmarkAction
      const canonical = window.__tylinaBenchmark.events.find(
        ({ detail }) => detail.sourceRevision > action.baseRevision
      )
      const preview = window.__tylinaBenchmark.events.find(({ detail }) =>
        detail.sourceRevision === action.baseRevision + 1 &&
        detail.previewSourceRevision >= detail.sourceRevision &&
        detail.compileStatus === 'success'
      )
      const finalRange = preview?.detail.selectedSourceRange
      return {
        symbol: action.symbol,
        canonicalAcceptMs: canonical.t - action.startedAt,
        previewMs: preview.t - action.startedAt,
        revisionDelta: preview.detail.sourceRevision - action.baseRevision,
        baseSelectionStart: action.baseSelectionStart,
        baseSelectionEnd: action.baseSelectionEnd,
        finalSelectionStart: finalRange?.start.offset ?? null,
        finalSelectionEnd: finalRange?.end.offset ?? null
      }
    })()`)
    assertSymbolInsertionSample(sample)
    insertions.push(sample)
  }

  await dispatchKey(client, {
    key: 'Escape',
    code: 'Escape',
    windowsVirtualKeyCode: 27
  })
  await waitForCdpValue(
    client,
    `!document.querySelector('[data-testid="symbol-palette"]')`,
    { timeoutMs: 3_000, description: 'Symbol Picker to close' }
  )
  const dimensions = await evaluateCdp(client, `(() => ({
    pages: document.querySelectorAll('.typst-page').length,
    domElements:
      document.querySelectorAll('.typstIncrementalSvgRoot svg *').length
  }))()`)
  return {
    paletteReadyMs: paletteReadyAt - paletteOpenedAt,
    insertions,
    dimensions
  }
}

export function createSymbolPalettePerformanceResult({
  browserVersion,
  measurement,
  environment
}) {
  return {
    schemaVersion: 1,
    suite: 'electron',
    variant:
      `electron-${environment.electronMode}-release-sidecar-symbol-palette`,
    profile: environment.profile,
    environment: `electron-${environment.electronMode}-release-sidecar`,
    browser: browserVersion.product,
    fixture: 'symbol-palette-empty-draft',
    fixtureName: 'Symbol Palette empty Draft',
    mappingKind: 'text',
    samples: environment.sampleCount,
    sourceBytes: 0,
    sourceSha256: EMPTY_SOURCE_SHA256,
    pages: measurement.dimensions.pages,
    domElements: measurement.dimensions.domElements,
    metrics: {
      symbolPaletteReady: createDurationSummary([
        measurement.paletteReadyMs
      ]),
      symbolInsertionCanonicalAccept: createDurationSummary(
        measurement.insertions.map((sample) => sample.canonicalAcceptMs)
      ),
      symbolInsertionPreview: createDurationSummary(
        measurement.insertions.map((sample) => sample.previewMs)
      ),
      symbolInsertionRevisionDelta: createValueSummary(
        measurement.insertions.map((sample) => sample.revisionDelta),
        'count'
      )
    }
  }
}

async function prepareEmptyDraftInsertionTarget(client) {
  await waitForCdpValue(
    client,
    `document.querySelector(
      'textarea[data-testid="document-input-bridge"]'
    ) instanceof HTMLTextAreaElement`,
    { timeoutMs: 10_000, description: 'the empty Draft Document input bridge' }
  )
  await evaluateCdp(client, `(() => {
    const input = document.querySelector(
      'textarea[data-testid="document-input-bridge"]'
    )
    if (!(input instanceof HTMLTextAreaElement)) {
      throw new Error('Missing Document input bridge in the empty Draft')
    }
    input.focus({ preventScroll: true })
  })()`)
  await client.send('Input.insertText', { text: 'x' })
  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      return detail?.mainSourceLength === 1 &&
        detail.selectedSourceRange?.start.offset === 1 &&
        detail.selectedSourceRange?.end.offset === 1
    })()`,
    { timeoutMs: 5_000, description: 'the benchmark Draft insertion' }
  )
  const insertedRevision = await evaluateCdp(
    client,
    'window.__tylinaBenchmark.events.at(-1).detail.sourceRevision'
  )
  await dispatchKey(client, {
    key: 'Backspace',
    code: 'Backspace',
    windowsVirtualKeyCode: 8
  })
  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const range = detail?.selectedSourceRange
      // A filesystem metadata refresh can advance the workspace revision too.
      // Verify the canonical document is empty, rather than counting metadata changes.
      return detail?.sourceRevision >= ${insertedRevision + 1} &&
        detail.mainSourceLength === 0 &&
        detail.previewSourceRevision >= detail.sourceRevision &&
        detail.compileStatus === 'success' &&
        range?.start.offset === 0 &&
        range?.end.offset === 0 &&
        Boolean(document.querySelector('[data-testid="source-whitespace-hint"]'))
    })()`,
    { timeoutMs: 15_000, description: 'the restored empty Draft insertion point' }
  )
}

async function openSymbolPalette(client) {
  const point = await evaluateCdp(client, `(() => {
    const hint = document.querySelector('[data-testid="source-whitespace-hint"]')
    const rect = hint?.getBoundingClientRect()
    return rect
      ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      : null
  })()`)
  if (!point) throw new Error('The empty Draft caret has no viewport position')
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: point.x,
    y: point.y
  })
  await waitForCdpValue(
    client,
    `document.querySelector(
      '[data-testid="document-blank-line-insert"]'
    )?.getAttribute('data-visible') === 'true'`,
    { timeoutMs: 5_000, description: 'the blank-line insert button' }
  )
  await evaluateCdp(client, `document.querySelector(
    '[data-testid="document-blank-line-insert"]'
  )?.click()`)
  await waitForCdpValue(
    client,
    `(() => {
      const input = document.querySelector('.quickInsertSearch input')
      return input instanceof HTMLInputElement &&
        document.activeElement === input
    })()`,
    {
      timeoutMs: 5_000,
      description: 'focused Quick Insert search before Symbol Picker'
    }
  )
  await client.send('Input.insertText', { text: 'symbol picker' })
  await waitForCdpValue(
    client,
    `document.querySelectorAll('[role="option"]').length === 1 &&
      document.querySelector('[role="option"]')?.id ===
        'quick-insert-symbols'`,
    { timeoutMs: 3_000, description: 'Symbol Picker in Quick Insert' }
  )
  return evaluateCdp(client, `(() => {
    const button = document.querySelector('#quick-insert-symbols')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Symbol Picker Quick Insert item')
    }
    const startedAt = performance.now()
    button.click()
    return startedAt
  })()`).then(async (startedAt) => {
    await waitForCdpValue(
      client,
      `Boolean(document.querySelector(
        '[data-testid="symbol-palette"] .symbolCell'
      ))`,
      {
        timeoutMs: 15_000,
        description: 'Tinymist symbols in the real Symbol Picker'
      }
    )
    return startedAt
  })
}

function assertSymbolInsertionSample(sample) {
  if (sample.revisionDelta !== 1) {
    throw new Error(
      `Symbol Picker insertion advanced source by ${sample.revisionDelta} revisions`
    )
  }
  if (
    sample.finalSelectionStart === null ||
    sample.finalSelectionStart !== sample.finalSelectionEnd ||
    sample.finalSelectionStart <= sample.baseSelectionEnd
  ) {
    throw new Error(
      'Symbol Picker insertion did not advance a collapsed canonical selection'
    )
  }
}
