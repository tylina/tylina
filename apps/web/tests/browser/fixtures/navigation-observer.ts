import type { Page } from '@playwright/test'

/** Delays only real WASM navigation receipts; keeps a bounded trace of input ownership for failures. */
export async function observeDocumentNavigation(page: Page, delayMs: number,
  receiptKinds = ['documentTargetForVisualNavigation'], maxEvents = 250) {
  await page.addInitScript(({ delayMs, receiptKinds, maxEvents }) => {
    const events: unknown[] = []
    const state = { events, delayed: 0 }
    Object.assign(window, { navigationObservation: state })
    const record = (event: unknown) => { events.push(event); if (events.length > maxEvents) events.shift() }
    const OriginalWorker = window.Worker
    window.Worker = class extends OriginalWorker {
      private requests = new Map<number, string>()
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        if (options?.name !== 'Tylina compiler') return
        super.addEventListener('message', (event) => {
          if (event.data?.type) return // Progress and file requests are not query receipts.
          const kind = this.requests.get(event.data.id)
          if (!kind) return
          this.requests.delete(event.data.id)
          record({ type: 'provider-result', at: performance.now(), kind, id: event.data.id,
            ...(['documentTargetForHit', 'validateWorkspace'].includes(kind)
              ? { receipt: event.data } : {}) })
          if (!receiptKinds.includes(kind) || delayMs === 0) return
          state.delayed++
          event.stopImmediatePropagation()
          setTimeout(() => {
            record({ type: 'provider-delivery', at: performance.now(), kind, id: event.data.id })
            this.dispatchEvent(new MessageEvent('message', { data: event.data }))
          }, delayMs)
        })
      }
      override postMessage(message: any, options?: any) {
        if (message?.query?.kind) {
          this.requests.set(message.id, message.query.kind)
          record({ type: 'provider-request', at: performance.now(), id: message.id, kind: message.query.kind,
            query: message.query, direction: message.query.direction, offset: message.query.offset })
        }
        super.postMessage(message, options)
      }
    }
    const describe = (target: EventTarget | null) => target instanceof HTMLElement
      ? { tag: target.tagName, testId: target.dataset.testid, className: target.className,
        inputEnabled: target.dataset.inputEnabled,
        readOnly: target instanceof HTMLTextAreaElement ? target.readOnly : undefined }
      : null
    for (const type of ['pointerdown', 'keydown', 'beforeinput', 'input', 'compositionstart', 'compositionend', 'focusin', 'focusout']) {
      document.addEventListener(type, (event) => {
        const root = document.querySelector<HTMLElement>('[data-testid="tylina-root"]')
        record({ type, at: performance.now(), target: describe(event.target), active: describe(document.activeElement),
          key: event instanceof KeyboardEvent ? event.key : undefined,
          data: event instanceof InputEvent ? event.data : undefined,
          prevented: event.defaultPrevented, compile: root?.dataset.compileStatus,
          lens: Boolean(document.querySelector('[data-testid="source-lens"]')),
          preamble: Boolean(document.querySelector('[data-testid="document-preamble-area"]')) })
      }, true)
    }
  }, { delayMs, receiptKinds, maxEvents })
  return () => page.evaluate(() => (window as unknown as {
    navigationObservation: { events: unknown[]; delayed: number }
  }).navigationObservation)
}
