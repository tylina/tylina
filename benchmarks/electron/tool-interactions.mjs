import {
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import { dispatchKey } from './source-interactions.mjs'

const PRIMARY_SHIFT_MODIFIERS = process.platform === 'darwin' ? 12 : 10

export async function verifyDocumentCursorSemantics(client) {
  await waitForCdpValue(
    client,
    `Boolean(
      document.querySelector('.documentSurface[data-preview-kind="typst"]') &&
      document.querySelector('.typstPage')
    )`,
    { timeoutMs: 3_000, description: 'editable Document cursor surface' }
  )
  const cursors = await evaluateCdp(client, `(() => {
    const surface = document.querySelector('.documentSurface[data-preview-kind="typst"]')
    const page = document.querySelector('.typstPage')
    if (!(surface instanceof HTMLElement) || !(page instanceof HTMLElement)) {
      throw new Error('Missing editable Document cursor target')
    }
    return {
      surface: getComputedStyle(surface).cursor,
      page: getComputedStyle(page).cursor
    }
  })()`)
  if (cursors.surface !== 'text' || cursors.page !== 'text') {
    throw new Error(
      `Document must expose an editing cursor; received ${JSON.stringify(cursors)}`
    )
  }
  return cursors
}

export async function verifyFontBrowserQuickInsert(client) {
  await evaluateCdp(client, `(() => {
    const input = document.querySelector(
      'textarea[data-testid="document-input-bridge"]'
    )
    if (!(input instanceof HTMLTextAreaElement)) {
      throw new Error('Missing Document input bridge before Quick Insert')
    }
    input.focus({ preventScroll: true })
  })()`)
  await dispatchKey(client, {
    key: 'I',
    code: 'KeyI',
    windowsVirtualKeyCode: 73,
    modifiers: PRIMARY_SHIFT_MODIFIERS
  })
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.quickInsertSearch input'))`,
    { timeoutMs: 3_000, description: 'Quick Insert search before Fonts' }
  )
  await client.send('Input.insertText', { text: 'font settings' })
  await waitForCdpValue(
    client,
    `document.querySelectorAll('[role="option"]').length === 1 &&
      document.querySelector('[role="option"]')?.id === 'quick-insert-font-settings'`,
    { timeoutMs: 3_000, description: 'Fonts option in Quick Insert' }
  )
  await dispatchKey(client, {
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13
  })
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.fontBrowser')) &&
      !document.querySelector('.quickInsertPalette')`,
    { timeoutMs: 3_000, description: 'Fonts modal opened from Quick Insert' }
  )
  await evaluateCdp(client, `(() => {
    const button = document.querySelector('.fontBrowser .editorToolHeader button')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Fonts close button')
    }
    button.click()
  })()`)
  await waitForCdpValue(
    client,
    `!document.querySelector('.fontBrowser')`,
    { timeoutMs: 3_000, description: 'Fonts modal to close after Quick Insert check' }
  )
}

export async function measureSymbolPaletteInsertions(client, sampleCount) {
  const paletteOpenedAt = await evaluateCdp(client, `(() => {
    const input = document.querySelector(
      'textarea[data-testid="document-input-bridge"]'
    )
    if (!(input instanceof HTMLTextAreaElement)) {
      throw new Error('Missing Document input bridge before opening Symbol Picker')
    }
    input.focus({ preventScroll: true })
    return performance.now()
  })()`)
  await dispatchKey(client, {
    key: 'P',
    code: 'KeyP',
    windowsVirtualKeyCode: 80,
    modifiers: PRIMARY_SHIFT_MODIFIERS
  })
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
  const paletteReadyAt = await evaluateCdp(client, 'performance.now()')
  const insertionSamples = []

  for (let index = 0; index < sampleCount; index += 1) {
    const action = await evaluateCdp(client, `(() => {
      const benchmark = window.__tylinaBenchmark
      const latest = benchmark.events.at(-1)?.detail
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
      `(() => {
        const action = window.__tylinaSymbolBenchmarkAction
        return window.__tylinaBenchmark.events.some(
          ({ detail }) => detail.sourceRevision > action.baseRevision
        )
      })()`,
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
    insertionSamples.push(sample)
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

  return {
    paletteReadyMs: paletteReadyAt - paletteOpenedAt,
    insertions: insertionSamples
  }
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
