import { evaluateCdp, waitForCdpValue } from './cdp-client.mjs'

export async function waitForEditorReady(client, { mainFilePath } = {}) {
  try {
    await waitForCdpValue(
      client,
      `(() => {
        const root = document.querySelector('[data-testid="tylina-root"]')
        return Boolean(
          root?.dataset.compileStatus === 'success' &&
          document.querySelector('.typstIncrementalSvgRoot svg') &&
          document.querySelector('.typst-page-inner[data-page-number="0"]')
        )
      })()`,
      { timeoutMs: 60_000, description: 'the real Electron document preview' }
    )
    if (mainFilePath) {
      // The initial Draft may paint successfully before the CLI workspace opens.
      await waitForCdpValue(client, `(async () => {
        const detail = await new Promise((resolve) => {
          window.addEventListener('tylina:rendered', (event) => resolve(event.detail), { once: true })
          window.dispatchEvent(new Event('tylina:request-rendered-snapshot'))
        })
        return detail.mainFilePath === ${JSON.stringify(mainFilePath)} &&
          detail.compileStatus === 'success' &&
          detail.previewSourceRevision === detail.sourceRevision
      })()`, { timeoutMs: 15_000, description: 'the requested workspace preview' })
    }
  } catch (error) {
    const rendererState = await evaluateCdp(client, `(() => {
      const root = document.querySelector('[data-testid="tylina-root"]')
      return {
        rootPresent: Boolean(root),
        compileStatus: root?.dataset.compileStatus ?? null,
        previewKind: root?.dataset.previewKind ?? null,
        recoveryText:
          document.querySelector('.rootErrorRecovery')?.textContent?.trim() ?? null,
        compileError:
          document.querySelector('[data-testid="preview-first-render-error"]')
            ?.textContent?.trim() ??
          document.querySelector('[data-testid="compile-notice"]')
            ?.textContent?.trim() ??
          null,
        bodyText: document.body?.innerText?.slice(0, 800) ?? null
      }
    })()`).catch(() => null)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}; ` +
      `renderer state: ${JSON.stringify(rendererState)}`
    )
  }
}

export async function installInstrumentation(client) {
  await evaluateCdp(client, `(() => {
    const state = {
      events: [],
      mutations: [],
      pointerEvents: [],
      collectPointerEvents: false,
      pointerActionId: 0,
      pointerActionLabel: 'unassigned',
      pointerEventSequence: 0,
      activePointerEventIds: {},
      sourceActionId: 0,
      activeSourceAction: null,
      actionStartedAt: 0,
      baseRevision: 0,
      baseGeneration: 0,
      eventSequence: 0,
      lastEvent: null,
      errors: []
    }
    window.__tylinaBenchmark = state
    window.addEventListener('tylina:rendered', (event) => {
      const t = performance.now()
      state.eventSequence += 1
      state.lastEvent = {
        sequence: state.eventSequence,
        t,
        detail: event.detail
      }
      state.events.push({ t, detail: event.detail })
      const action = state.activeSourceAction
      if (!action) return
      const { detail } = event
      const markStage = (stage) => {
        if (action.markedStages[stage]) return
        action.markedStages[stage] = true
        performance.mark(
          \`tylina:source:\${action.label}:\${action.id}:stage:\${stage}\`
        )
      }
      if (
        action.trackCanonicalStages &&
        detail.sourceRevision > state.baseRevision
      ) {
        markStage('first-canonical')
      }
      if (
        action.trackCanonicalStages &&
        detail.sourceRevision >= action.targetRevision
      ) {
        markStage('final-canonical')
      }
      if (
        detail.sourceRevision >= action.targetRevision &&
        detail.previewSourceRevision ===
          detail.sourceRevision +
            (detail.compileInputVariant === 'canonical' ? 0 : 1) &&
        detail.previewRenderGeneration > state.baseGeneration &&
        detail.compileStatus === 'success'
      ) {
        markStage('preview')
        if (detail.selectedRenderedPositions.length > 0) {
          markStage('feedback')
        }
      }
    })
    window.addEventListener('error', (event) => {
      state.errors.push({
        type: 'error',
        message: event.message,
        stack: event.error?.stack ?? null
      })
    })
    window.addEventListener('unhandledrejection', (event) => {
      state.errors.push({
        type: 'unhandledrejection',
        message: event.reason instanceof Error
          ? event.reason.message
          : String(event.reason),
        stack: event.reason instanceof Error ? event.reason.stack ?? null : null
      })
    })
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
      const recordPointerEvent = (phase) => {
        if (!state.collectPointerEvents) return
        const eventId = phase === 'start'
          ? ++state.pointerEventSequence
          : state.activePointerEventIds[type]
        if (!eventId) return
        if (phase === 'start') {
          state.activePointerEventIds[type] = eventId
        } else {
          delete state.activePointerEventIds[type]
        }
        const t = performance.now()
        state.pointerEvents.push({ type, phase, t })
        performance.mark(
          \`tylina:pointer:\${state.pointerActionLabel}:\${state.pointerActionId}:\` +
          \`\${eventId}:\${type}:\${phase}\`
        )
      }
      document.addEventListener(type, () => recordPointerEvent('start'), true)
      document.addEventListener(type, () => recordPointerEvent('end'))
    }
    const root = document.querySelector('.typstIncrementalSvgRoot')
    state.observer = new MutationObserver((records) => {
      const touchesSvg = records.some((record) => {
        if (record.target instanceof SVGElement) return true
        return [...record.addedNodes, ...record.removedNodes].some(
          (node) => node instanceof SVGElement || node?.querySelector?.('svg')
        )
      })
      state.mutations.push({
        t: performance.now(),
        records: records.length,
        touchesSvg
      })
    })
    state.observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true
    })
    return true
  })()`)
}

export async function requestCurrentRenderedSnapshot(client) {
  const previousEventCount = await evaluateCdp(
    client,
    'window.__tylinaBenchmark?.events?.length ?? 0'
  )
  await evaluateCdp(client, `(() => {
    window.dispatchEvent(new Event('tylina:request-rendered-snapshot'))
    return true
  })()`)
  await waitForCdpValue(
    client,
    `window.__tylinaBenchmark.events.length > ${previousEventCount}`,
    { timeoutMs: 3_000, description: 'the current rendered editor snapshot' }
  )
}

export function compactRenderedEventHistory(client) {
  return evaluateCdp(client, `(() => {
    const events = window.__tylinaBenchmark?.events
    if (!Array.isArray(events) || events.length <= 1) return events?.length ?? 0
    events.splice(0, events.length - 1)
    return events.length
  })()`)
}
