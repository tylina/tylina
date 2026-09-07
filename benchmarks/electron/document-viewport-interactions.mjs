import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { evaluateCdp, waitForCdpValue } from './cdp-client.mjs'

export async function scrollToDocumentEdge(client, edge) {
  await evaluateCdp(client, `(() => {
    const surface = document.querySelector('.documentSurface')
    if (!surface) throw new Error('Missing Document viewport')
    surface.scrollTop = ${edge === 'start' ? '0' : 'surface.scrollHeight'}
  })()`)
}

export async function waitForPageVisibility(client, edge) {
  await waitForCdpValue(
    client,
    `(() => {
      const page = document.querySelector(
        ${JSON.stringify(`.typst-page:${edge === 'first' ? 'first' : 'last'}-of-type`)}
      )
      return page?.checkVisibility({ contentVisibilityAuto: true }) === true
    })()`,
    {
      timeoutMs: 3_000,
      description: `${edge} SVG page to become visible after scrolling`
    }
  )
}

export function pageIsVisible(client, edge) {
  return evaluateCdp(
    client,
    `document.querySelector(
      ${JSON.stringify(`.typst-page:${edge === 'first' ? 'first' : 'last'}-of-type`)}
    )?.checkVisibility({ contentVisibilityAuto: true }) === true`
  )
}

export async function captureViewportScreenshot(client, directory, filename) {
  mkdirSync(directory, { recursive: true })
  const screenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  })
  writeFileSync(join(directory, filename), Buffer.from(screenshot.data, 'base64'))
}

export async function exerciseDocumentPreviewZoom(
  client,
  slidesMode,
  { fixtureId, screenshotDirectory } = {}
) {
  const prefix = slidesMode ? 'slides' : 'document'
  const before = await evaluateCdp(client, `(() => {
    const surface = document.querySelector('.documentSurface')
    const stack = surface?.querySelector('.typstPreviewStack')
    const viewport = ${slidesMode
      ? "surface?.querySelector('.documentPreviewStage')"
      : 'surface'}
    if (
      !(surface instanceof HTMLElement) ||
      !(stack instanceof HTMLElement) ||
      !(viewport instanceof HTMLElement)
    ) throw new Error('Missing ${prefix} zoom viewport')
    const viewportBounds = viewport.getBoundingClientRect()
    const stackBounds = stack.getBoundingClientRect()
    const x = viewportBounds.left + viewportBounds.width * 0.55
    const y = viewportBounds.top + viewportBounds.height * 0.45
    return {
      pageIndex: surface.dataset.slidesPageIndex ?? null,
      ratio: Number(surface.dataset.previewZoom),
      width: stackBounds.width,
      anchorX: (x - stackBounds.left) / stackBounds.width,
      anchorY: (y - stackBounds.top) / stackBounds.height,
      x,
      y
    }
  })()`)
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: before.x,
    y: before.y,
    deltaX: 0,
    deltaY: -19,
    modifiers: 2
  })
  const partialRatio = await evaluateCdp(
    client,
    `document.querySelector('.documentSurface')?.dataset.previewZoom`
  )
  if (partialRatio !== '1') {
    throw new Error(`${prefix} preview zoom reacted before the Tinymist wheel threshold`)
  }
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: before.x,
    y: before.y,
    deltaX: 0,
    deltaY: -1,
    modifiers: 2
  })
  const zoomed = await waitForCdpValue(
    client,
    `(() => {
      const surface = document.querySelector('.documentSurface')
      const stack = surface?.querySelector('.typstPreviewStack')
      if (!(surface instanceof HTMLElement) || !(stack instanceof HTMLElement)) return null
      if (surface.dataset.previewZoom !== '1.1' || !document.querySelector(
        '.appTitlebar [data-action="reset-preview-zoom"]'
      )) return null
      const viewport = ${slidesMode ? "surface.querySelector('.documentPreviewStage')" : 'surface'}
      const bounds = stack.getBoundingClientRect()
      return {
        pageIndex: surface.dataset.slidesPageIndex ?? null,
        width: bounds.width,
        scrollLeft: viewport.scrollLeft,
        scrollTop: viewport.scrollTop,
        maxScrollLeft: viewport.scrollWidth - viewport.clientWidth,
        maxScrollTop: viewport.scrollHeight - viewport.clientHeight,
        projectedX: bounds.left + ${before.anchorX} * bounds.width,
        projectedY: bounds.top + ${before.anchorY} * bounds.height,
        reset: document.querySelector(
          '.appTitlebar [data-action="reset-preview-zoom"]'
        ) !== null
      }
    })()`,
    { timeoutMs: 2_000, description: `${prefix} modified-wheel zoom` }
  )
  if (zoomed.width < before.width * 1.09) {
    throw new Error(`${prefix} preview did not visibly zoom`)
  }
  if (
    !anchorIsAtReachablePosition(zoomed.projectedX - before.x, zoomed.scrollLeft, zoomed.maxScrollLeft) ||
    !anchorIsAtReachablePosition(zoomed.projectedY - before.y, zoomed.scrollTop, zoomed.maxScrollTop)
  ) {
    throw new Error(
      `${prefix} preview zoom did not preserve its pointer anchor: ` +
      JSON.stringify({ before, zoomed })
    )
  }
  if (slidesMode && zoomed.pageIndex !== before.pageIndex) {
    throw new Error('Slides preview zoom also changed the current slide')
  }
  if (!zoomed.reset) {
    throw new Error(`${prefix} preview did not expose reset in the titlebar chrome`)
  }

  const resetTarget = await evaluateCdp(client, `(() => {
    const reset = document.querySelector(
      '.appTitlebar [data-action="reset-preview-zoom"]'
    )
    const chromeSurface = document.querySelector('.documentChromeSurface')
    if (!(reset instanceof HTMLElement)) {
      throw new Error('Missing titlebar preview zoom reset control')
    }
    if (!(chromeSurface instanceof HTMLElement)) {
      throw new Error('Missing document chrome surface')
    }
    const bounds = reset.getBoundingClientRect()
    const surfaceBounds = chromeSurface.getBoundingClientRect()
    return {
      x: bounds.left + bounds.width / 2,
      y: bounds.top + bounds.height / 2,
      awayX: surfaceBounds.left + surfaceBounds.width / 2,
      awayY: Math.min(surfaceBounds.bottom - 1, surfaceBounds.top + 160)
    }
  })()`)
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: resetTarget.awayX,
    y: resetTarget.awayY
  })
  await new Promise((resolve) => setTimeout(resolve, 500))
  const hiddenOpacity = await evaluateCdp(
    client,
    `getComputedStyle(document.querySelector(
      '.appTitlebar [data-action="reset-preview-zoom"]'
    )).opacity`
  )
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: resetTarget.x,
    y: resetTarget.y
  })
  await new Promise((resolve) => setTimeout(resolve, 180))
  const visibleOpacity = await evaluateCdp(
    client,
    `getComputedStyle(document.querySelector(
      '.appTitlebar [data-action="reset-preview-zoom"]'
    )).opacity`
  )
  if (Number(hiddenOpacity) > 0.01 || Number(visibleOpacity) < 0.99) {
    throw new Error(
      'Preview zoom reset did not reveal with the titlebar chrome: ' +
      JSON.stringify({ hiddenOpacity, visibleOpacity, resetTarget })
    )
  }
  if (slidesMode && screenshotDirectory) {
    await captureViewportScreenshot(
      client,
      screenshotDirectory,
      `${fixtureId ?? 'fixture'}-slides-zoom.png`
    )
  }
  await evaluateCdp(client, `document.querySelector(
    '.appTitlebar [data-action="reset-preview-zoom"]'
  )?.click()`)
  await waitForCdpValue(
    client,
    `document.querySelector('.documentSurface')?.dataset.previewZoom === '1'`,
    { timeoutMs: 2_000, description: `${prefix} zoom reset` }
  )
  return slidesMode
    ? { slidesPreviewZoom: true, slidesPreviewZoomReset: true }
    : { documentPreviewZoom: true }
}


function anchorIsAtReachablePosition(delta, scroll, maximum) {
  // A centered slide that still fits vertically cannot scroll to a negative
  // offset. Require the exact reachable anchor, including native scroll clamps.
  const desired = Math.max(0, Math.min(maximum, scroll + delta))
  return Math.abs(desired - scroll) <= 5
}
