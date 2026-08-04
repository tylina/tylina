import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import {
  focusDocumentHistoryOwner,
  verifySlideDuplicateDeleteRoundTrip,
  verifySlideReorderAndUndo
} from './slides-reorder-interactions.mjs'
import {
  verifyDocumentFilmstripNavigation,
  verifySlidesWorkspace
} from './slides-workspace-interactions.mjs'
import { dispatchKey } from './source-interactions.mjs'

export async function measureMultiPageViewport(
  client,
  sampleCount,
  {
    fixtureId,
    fixtureSource,
    onSlidesModeCheckpoint,
    screenshotDirectory,
    slidesMemoryCycleCount = 1
  } = {}
) {
  const pageCount = await evaluateCdp(
    client,
    "document.querySelectorAll('.typst-page').length"
  )
  if (pageCount < 2) {
    const slidesMode = await measureSlidesMode(client, {
      fixtureId,
      fixtureSource,
      onSlidesModeCheckpoint,
      pageCount,
      screenshotDirectory,
      slidesMemoryCycleCount
    })
    return {
      supported: true,
      scrollToLastPageMs: Array.from({ length: sampleCount }, () => 0),
      lastPageVisible: true,
      firstPageVisibleAfterReturn: true,
      ...slidesMode
    }
  }

  const supported = await evaluateCdp(
    client,
    `typeof document.querySelector('.typst-page')?.checkVisibility === 'function'`
  )
  if (!supported) {
    throw new Error('Electron does not support content-visibility state checks')
  }

  const durations = []
  for (let index = 0; index < sampleCount; index += 1) {
    await scrollToDocumentEdge(client, 'start')
    await waitForPageVisibility(client, 'first')
    const duration = await evaluateCdp(client, `new Promise((resolve) => {
      const surface = document.querySelector('.documentSurface')
      const lastPage = document.querySelector('.typst-page:last-of-type')
      if (!surface || !lastPage) throw new Error('Missing multi-page preview')
      const startedAt = performance.now()
      surface.scrollTop = surface.scrollHeight
      const observe = () => {
        if (lastPage.checkVisibility({ contentVisibilityAuto: true })) {
          requestAnimationFrame(() => resolve(performance.now() - startedAt))
          return
        }
        requestAnimationFrame(observe)
      }
      requestAnimationFrame(observe)
    })`)
    durations.push(duration)
  }

  const lastPageVisible = await pageIsVisible(client, 'last')
  if (screenshotDirectory) {
    await captureViewportScreenshot(
      client,
      screenshotDirectory,
      `${fixtureId ?? 'fixture'}-last-page.png`
    )
  }
  await scrollToDocumentEdge(client, 'start')
  await waitForPageVisibility(client, 'first')
  const firstPageVisibleAfterReturn = await pageIsVisible(client, 'first')
  if (screenshotDirectory) {
    await captureViewportScreenshot(
      client,
      screenshotDirectory,
      `${fixtureId ?? 'fixture'}-first-page.png`
    )
  }
  const slidesMode = await measureSlidesMode(client, {
    fixtureId,
    fixtureSource,
    onSlidesModeCheckpoint,
    pageCount,
    screenshotDirectory,
    slidesMemoryCycleCount
  })

  return {
    supported,
    scrollToLastPageMs: durations,
    lastPageVisible,
    firstPageVisibleAfterReturn,
    ...slidesMode
  }
}

async function scrollToDocumentEdge(client, edge) {
  await evaluateCdp(client, `(() => {
    const surface = document.querySelector('.documentSurface')
    if (!surface) throw new Error('Missing Document viewport')
    surface.scrollTop = ${edge === 'start' ? '0' : 'surface.scrollHeight'}
  })()`)
}

async function waitForPageVisibility(client, edge) {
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

function pageIsVisible(client, edge) {
  return evaluateCdp(
    client,
    `document.querySelector(
      ${JSON.stringify(`.typst-page:${edge === 'first' ? 'first' : 'last'}-of-type`)}
    )?.checkVisibility({ contentVisibilityAuto: true }) === true`
  )
}

async function captureViewportScreenshot(client, directory, filename) {
  mkdirSync(directory, { recursive: true })
  const screenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  })
  writeFileSync(join(directory, filename), Buffer.from(screenshot.data, 'base64'))
}

export async function measureSlidesMode(
  client,
  {
    fixtureId,
    fixtureSource,
    onSlidesModeCheckpoint,
    pageCount,
    screenshotDirectory,
    slidesMemoryCycleCount = 1
  }
) {
  const startedAt = await evaluateCdp(client, 'performance.now()')
  const documentZoom = await exerciseDocumentPreviewZoom(client, false)
  await toggleSlidesMode(client)
  await waitForCdpValue(
    client,
    `document.querySelector('.documentSurface')?.dataset.slidesMode === 'true'`,
    { timeoutMs: 3_000, description: 'Slides Mode to open' }
  )
  const slidesZoom = await exerciseDocumentPreviewZoom(client, true, {
    fixtureId,
    screenshotDirectory
  })
  const arrowNavigation = await exerciseSlidesArrowNavigation(client, pageCount)
  const wheelNavigation = await exerciseSlidesWheelNavigation(client, pageCount)
  const workspaceVerification = await verifySlidesWorkspace(client, {
    fixtureId,
    fixtureSource,
    pageCount
  })
  const currentPageVisible = await evaluateCdp(client, `(() => {
    const surface = document.querySelector('.documentSurface')
    const pageIndex = surface?.dataset.slidesPageIndex
    const page = document.querySelector(
      \`.typst-page[data-page-number="\${pageIndex}"]\`
    )
    return page?.checkVisibility({ contentVisibilityAuto: true }) === true
  })()`)
  const openedAt = await evaluateCdp(client, 'performance.now()')
  await onSlidesModeCheckpoint?.('afterOpen')
  if (screenshotDirectory) {
    await captureViewportScreenshot(
      client,
      screenshotDirectory,
      `${fixtureId ?? 'fixture'}-slides-mode.png`
    )
  }
  const customConstructor = fixtureId === 'touying'
    ? await verifyCustomSlideConstructorAndUndo(client, {
        fixtureId,
        screenshotDirectory
      })
    : {}
  let slideActions = {}
  if (fixtureId === 'touying') {
    await verifyContextInsertMenuAnchor(client)
    slideActions = await verifySlideDuplicateDeleteRoundTrip(client)
    await verifySlideReorderAndUndo(client)
  }
  await onSlidesModeCheckpoint?.('afterActions')
  await toggleSlidesMode(client)
  await waitForCdpValue(
    client,
    `document.querySelector('.documentSurface')?.dataset.slidesMode === 'false'`,
    { timeoutMs: 3_000, description: 'Slides Mode to close' }
  )
  await onSlidesModeCheckpoint?.('afterExit')
  await repeatSlidesModeMemoryCycles(client, {
    count: slidesMemoryCycleCount,
    onCheckpoint: onSlidesModeCheckpoint
  })
  const documentFilmstrip = await verifyDocumentFilmstripNavigation(client, {
    pageCount
  })
  if (screenshotDirectory && documentFilmstrip.documentFilmstripNavigation) {
    await captureViewportScreenshot(
      client,
      screenshotDirectory,
      `${fixtureId ?? 'fixture'}-document-filmstrip.png`
    )
  }
  return {
    slidesModeOpenMs: openedAt - startedAt,
    slidesModeMemoryCycles: slidesMemoryCycleCount,
    slidesModePageVisible: currentPageVisible,
    ...documentZoom,
    ...slidesZoom,
    ...documentFilmstrip,
    ...workspaceVerification,
    ...customConstructor,
    ...slideActions,
    ...wheelNavigation,
    ...arrowNavigation
  }
}

async function exerciseDocumentPreviewZoom(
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
      if (surface.dataset.previewZoom !== '1.1') return null
      const bounds = stack.getBoundingClientRect()
      return {
        pageIndex: surface.dataset.slidesPageIndex ?? null,
        width: bounds.width,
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
    Math.abs(zoomed.projectedX - before.x) > 5 ||
    Math.abs(zoomed.projectedY - before.y) > 5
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

async function repeatSlidesModeMemoryCycles(client, { count, onCheckpoint }) {
  if (!onCheckpoint || count <= 1) return
  for (let cycle = 2; cycle <= count; cycle += 1) {
    await toggleSlidesMode(client)
    await waitForCdpValue(
      client,
      `(() => {
        const surface = document.querySelector('.documentSurface')
        const sidebar = document.querySelector('.slidesSidebar')
        const stage = sidebar?.getAttribute('data-constructor-stage')
        const image = sidebar?.querySelector('.slidesSidebarPageFrame img')
        return surface?.dataset.slidesMode === 'true' &&
          sidebar?.querySelector('.slidesSidebarList')?.getAttribute('aria-busy') === 'false' &&
          (stage === 'ready' || stage === 'error') &&
          image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
      })()`,
      { timeoutMs: 8_000, description: `settled Slides memory cycle ${cycle}` }
    )
    await onCheckpoint(`afterOpenCycle${cycle}`)
    await toggleSlidesMode(client)
    await waitForCdpValue(
      client,
      `document.querySelector('.documentSurface')?.dataset.slidesMode === 'false'`,
      { timeoutMs: 3_000, description: `Slides memory cycle ${cycle} to close` }
    )
    await onCheckpoint(`afterExitCycle${cycle}`)
  }
}

async function verifyCustomSlideConstructorAndUndo(
  client,
  { fixtureId, screenshotDirectory }
) {
  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const list = document.querySelector('.slidesSidebarList')
      if (
        !detail || list?.getAttribute('aria-busy') !== 'false' ||
        detail.compileStatus !== 'success'
      ) {
        window.__tylinaSlidesSettledRevision = null
        return false
      }
      const key = [
        detail.sourceRevision,
        detail.previewSourceRevision,
        detail.renderGeneration,
        detail.compileInputVariant
      ].join(':')
      const current = window.__tylinaSlidesSettledRevision
      if (!current || current.key !== key) {
        window.__tylinaSlidesSettledRevision = { key, since: performance.now() }
        return false
      }
      return performance.now() - current.since >= 120
    })()`,
    { timeoutMs: 5_000, description: 'settled Slides interaction revision' }
  )
  const initial = await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const list = document.querySelector('.slidesSidebarList')
      const add = document.querySelector('.slidesSidebarAdd')
      const thumbnails = document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      )
      if (
        !detail || !(list instanceof HTMLElement) ||
        !(add instanceof HTMLButtonElement) || add.disabled
      ) return null
      add.scrollIntoView({ block: 'center' })
      return {
        baseRevision: detail.sourceRevision,
        pageCount: thumbnails.length,
        thumbnailsRequestedAt: performance.now()
      }
    })()`,
    { timeoutMs: 5_000, description: 'custom slide constructor entry point' }
  )
  const bottomThumbnailsReadyAt = await waitForCdpValue(
    client,
    `(() => {
      const list = document.querySelector('.slidesSidebarList')
      if (!(list instanceof HTMLElement)) return null
      const listBounds = list.getBoundingClientRect()
      const visible = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      )].filter((thumbnail) => {
        const bounds = thumbnail.getBoundingClientRect()
        return bounds.bottom > listBounds.top && bounds.top < listBounds.bottom
      })
      if (visible.length === 0) return null
      const ready = visible.every((thumbnail) => {
        const image = thumbnail.querySelector('.slidesSidebarPageFrame img')
        return image instanceof HTMLImageElement && image.complete &&
          image.naturalWidth > 0 && image.naturalHeight > 0
      })
      return ready ? performance.now() : null
    })()`,
    { timeoutMs: 3_000, description: 'decoded scroll-end slide thumbnails' }
  )
  const addTarget = await waitForCdpValue(
    client,
    `(() => {
      const list = document.querySelector('.slidesSidebarList')
      const slot = document.querySelector(
        '.slidesSidebarList > .slidesSidebarAddSlot:last-child'
      )
      const add = slot?.querySelector('.slidesSidebarAdd')
      if (
        !(list instanceof HTMLElement) || !(slot instanceof HTMLElement) ||
        !(add instanceof HTMLButtonElement)
      ) return null
      const bounds = add.getBoundingClientRect()
      const listBounds = list.getBoundingClientRect()
      const x = bounds.left + bounds.width / 2
      const y = bounds.top + bounds.height / 2
      const hit = document.elementFromPoint(x, y)
      if (
        list.scrollTop <= 0 || bounds.top < listBounds.top ||
        bounds.bottom > listBounds.bottom ||
        !(hit instanceof Element) || !add.contains(hit)
      ) return null
      return { x, y, right: bounds.right, top: bounds.top }
    })()`,
    { timeoutMs: 3_000, description: 'scroll-end new-slide button to be visible and hittable' }
  )
  const startedAt = await evaluateCdp(client, 'performance.now()')
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: addTarget.x,
    y: addTarget.y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: addTarget.x,
    y: addTarget.y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
  const addMenuLayout = await waitForCdpValue(
    client,
    `(() => {
      const menu = document.querySelector('.slidesSidebarInsertMenu')
      const lastItem = menu?.querySelector('button:last-of-type')
      if (!(menu instanceof HTMLElement) || !(lastItem instanceof HTMLButtonElement)) {
        return null
      }
      const bounds = menu.getBoundingClientRect()
      const itemBounds = lastItem.getBoundingClientRect()
      const hit = document.elementFromPoint(
        itemBounds.left + itemBounds.width / 2,
        itemBounds.top + itemBounds.height / 2
      )
      return {
        bounds: {
          left: bounds.left,
          top: bounds.top,
          right: bounds.right,
          bottom: bounds.bottom,
          height: bounds.height
        },
        hitInside: hit instanceof Element && menu.contains(hit),
        hitName: hit instanceof Element ? hit.className || hit.tagName : null,
        innerHeight,
        parentIsBody: menu.parentElement === document.body,
        position: getComputedStyle(menu).position
      }
    })()`,
    { timeoutMs: 1_000, description: 'scroll-end new-slide menu layout' }
  )
  if (
    addMenuLayout.position !== 'fixed' || !addMenuLayout.parentIsBody ||
    addMenuLayout.bounds.left < addTarget.right ||
    addMenuLayout.bounds.top < 8 ||
    addMenuLayout.bounds.bottom > addMenuLayout.innerHeight - 8 ||
    !addMenuLayout.hitInside
  ) {
    throw new Error(
      `Scroll-end new-slide menu was not fully visible: ${JSON.stringify(addMenuLayout)}`
    )
  }
  await waitForCdpValue(
    client,
    `(() => {
      const first = document.querySelector(
        '.slidesSidebarInsertMenu button[role="menuitem"]:not(:disabled)'
      )
      return first instanceof HTMLButtonElement
    })()`,
    { timeoutMs: 1_000, description: 'immediate fixed new-slide actions' }
  )
  const readyAt = await waitForCdpValue(
    client,
    `(() => {
      const constructors = [...document.querySelectorAll(
        '.slidesSidebarInsertMenu button[data-slide-constructor]'
      )]
      const button = constructors.find(
        (candidate) => candidate.dataset.slideConstructor === 'canvas-slide'
      )
      const onlySlideSuffixes = constructors.every((candidate) =>
        candidate.dataset.slideConstructor?.endsWith('slide') === true
      )
      return button instanceof HTMLButtonElement && !button.disabled && onlySlideSuffixes
        ? performance.now()
        : null
    })()`,
    { timeoutMs: 20_000, description: 'compiled custom slide constructor' }
  )
  await waitForCdpValue(
    client,
    `(() => {
      const menu = document.querySelector('.slidesSidebarInsertMenu')
      const list = document.querySelector('.slidesSidebarList')
      if (!(menu instanceof HTMLElement) || !(list instanceof HTMLElement)) return false
      const bounds = menu.getBoundingClientRect()
      const listBounds = list.getBoundingClientRect()
      const hit = document.elementFromPoint(
        bounds.left + bounds.width / 2,
        bounds.bottom - 4
      )
      return bounds.top >= 8 && bounds.bottom <= listBounds.bottom - 8 &&
        hit instanceof Element && menu.contains(hit)
    })()`,
    {
      timeoutMs: 3_000,
      description: 'expanded constructor menu above the sidebar tool dock'
    }
  )
  if (screenshotDirectory) {
    await captureViewportScreenshot(
      client,
      screenshotDirectory,
      `${fixtureId ?? 'fixture'}-slides-add-menu.png`
    )
  }
  await evaluateCdp(client, `(() => {
    const button = document.querySelector(
      '.slidesSidebarInsertMenu button[data-slide-constructor="canvas-slide"]'
    )
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing compiled canvas-slide constructor')
    }
    button.click()
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      )]
      const inserted = thumbnails.at(-1)
      const active = document.querySelector(
        '.slidesSidebarThumbnail[aria-current="page"]'
      )
      const surface = document.querySelector('.documentSurface')
      return detail?.sourceRevision === ${initial.baseRevision + 1} &&
        detail.compileStatus === 'success' &&
        detail.previewSourceRevision === detail.sourceRevision +
          (detail.compileInputVariant === 'canonical' ? 0 : 1) &&
        thumbnails.length === ${initial.pageCount + 1} &&
        active === inserted &&
        surface?.dataset.slidesPageIndex === inserted?.dataset.pageIndex
    })()`,
    { timeoutMs: 20_000, description: 'custom slide insertion to compile' }
  )
  await focusDocumentHistoryOwner(client)
  await dispatchKey(client, {
    key: 'z',
    code: 'KeyZ',
    windowsVirtualKeyCode: 90,
    modifiers: process.platform === 'darwin' ? 4 : 2
  })
  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      return detail?.sourceRevision === ${initial.baseRevision + 2} &&
        detail.compileStatus === 'success' &&
        detail.previewSourceRevision === detail.sourceRevision +
          (detail.compileInputVariant === 'canonical' ? 0 : 1) &&
        document.querySelectorAll(
          '.slidesSidebarThumbnail[data-page-index]'
        ).length === ${initial.pageCount}
    })()`,
    { timeoutMs: 20_000, description: 'custom slide insertion Undo' }
  )
  return {
    slidesBottomThumbnailReadyMs:
      bottomThumbnailsReadyAt - initial.thumbnailsRequestedAt,
    slidesCustomConstructorDiscoveryMs: readyAt - startedAt,
    slidesCustomConstructorRoundTrip: true
  }
}

async function verifyContextInsertMenuAnchor(client) {
  await waitForCdpValue(
    client,
    `document.querySelector('.slidesSidebarList')?.getAttribute('aria-busy') === 'false'`,
    { timeoutMs: 5_000, description: 'settled Slides workspace before context insert' }
  )
  const target = await evaluateCdp(client, `(() => {
    const thumbnail = document.querySelector(
      '.slidesSidebarThumbnail[aria-current="page"]'
    )
    if (!(thumbnail instanceof HTMLButtonElement)) {
      throw new Error('Missing active slide thumbnail')
    }
    const bounds = thumbnail.getBoundingClientRect()
    return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }
  })()`)
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: target.x,
    y: target.y,
    button: 'right',
    buttons: 2,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: target.x,
    y: target.y,
    button: 'right',
    buttons: 0,
    clickCount: 1
  })
  await waitForCdpValue(
    client,
    `(() => {
      const action = document.querySelector(
        '.slidesSidebarContextMenu [data-action="insert"]'
      )
      if (!(action instanceof HTMLButtonElement) || action.disabled) return false
      action.click()
      return true
    })()`,
    { timeoutMs: 3_000, description: 'context new-slide action' }
  )
  await waitForCdpValue(
    client,
    `(() => {
      const menu = document.querySelector('.slidesSidebarInsertMenu')
      const lastItem = menu?.querySelector('button:last-of-type')
      if (!(menu instanceof HTMLElement) || !(lastItem instanceof HTMLButtonElement)) {
        return false
      }
      const bounds = menu.getBoundingClientRect()
      const itemBounds = lastItem.getBoundingClientRect()
      const hit = document.elementFromPoint(
        itemBounds.left + itemBounds.width / 2,
        itemBounds.top + itemBounds.height / 2
      )
      return getComputedStyle(menu).position === 'fixed' &&
        menu.parentElement === document.body &&
        bounds.left > ${target.x} && bounds.top >= 8 &&
        bounds.bottom <= innerHeight - 8 &&
        hit instanceof Element && menu.contains(hit)
    })()`,
    { timeoutMs: 3_000, description: 'context new-slide menu beside its invoking item' }
  )
  await evaluateCdp(client, `(() => {
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  })()`)
  await waitForCdpValue(
    client,
    `document.querySelector('.slidesSidebarInsertMenu') === null`,
    { timeoutMs: 1_000, description: 'context new-slide menu dismissal' }
  )
}

async function toggleSlidesMode(client) {
  await evaluateCdp(client, `(() => {
    const button = document.querySelector('.slidesModeButton')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Slides Mode titlebar button')
    }
    button.click()
  })()`)
}

async function exerciseSlidesArrowNavigation(client, pageCount) {
  const initialState = await evaluateCdp(client, `(() => {
    const input = document.querySelector(
      'textarea[data-testid="document-input-bridge"]'
    )
    const latest = window.__tylinaBenchmark.events.at(-1)?.detail
    if (!(input instanceof HTMLTextAreaElement) || !latest?.selectedSourceRange) {
      throw new Error('Missing Document caret before Slides arrow navigation')
    }
    input.focus({ preventScroll: true })
    window.__tylinaSlidesKeyEvents = []
    window.addEventListener('keydown', (event) => {
      if (!event.key.startsWith('Arrow')) return
      window.__tylinaSlidesKeyEvents.push({
        key: event.key,
        targetTag: event.target?.tagName ?? null,
        targetTestId: event.target?.getAttribute?.('data-testid') ?? null,
        defaultPrevented: event.defaultPrevented
      })
    }, true)
    return {
      pageIndex: document.querySelector('.documentSurface')?.dataset.slidesPageIndex,
      start: latest.selectedSourceRange.start.offset,
      end: latest.selectedSourceRange.end.offset
    }
  })()`)
  const visitedPages = new Set([initialState.pageIndex])
  let currentSelection = {
    start: initialState.start,
    end: initialState.end
  }

  for (const direction of [
    'ArrowUp', 'ArrowDown',
    'ArrowUp', 'ArrowDown',
    'ArrowUp', 'ArrowDown',
    'ArrowUp', 'ArrowDown'
  ]) {
    const move = await moveSlidesCaret(
      client,
      direction,
      currentSelection
    )
    if (move.sourceLensReached) {
      return createSlidesArrowNavigationResult(visitedPages, true)
    }
    currentSelection = move.selection
    visitedPages.add(await readSlidesPageIndexWithFocusedDocument(client))
  }

  if (pageCount < 2) {
    return createSlidesArrowNavigationResult(visitedPages, false)
  }

  for (let index = 0; index < 24; index += 1) {
    const move = await moveSlidesCaret(
      client,
      'ArrowDown',
      currentSelection
    )
    if (move.sourceLensReached) {
      return createSlidesArrowNavigationResult(visitedPages, true)
    }
    currentSelection = move.selection
    const pageIndex = await readSlidesPageIndexWithFocusedDocument(client)
    visitedPages.add(pageIndex)
    if (move.atBoundary) break
    if (visitedPages.size > 1 && index >= 5) break
  }
  for (let index = 0; visitedPages.size < 2 && index < 24; index += 1) {
    const move = await moveSlidesCaret(
      client,
      'ArrowUp',
      currentSelection
    )
    if (move.sourceLensReached) {
      return createSlidesArrowNavigationResult(visitedPages, true)
    }
    currentSelection = move.selection
    visitedPages.add(await readSlidesPageIndexWithFocusedDocument(client))
    if (move.atBoundary) break
  }
  if (visitedPages.size < 2) {
    throw new Error('Slides arrow navigation did not cross a rendered page')
  }

  return createSlidesArrowNavigationResult(visitedPages, false)
}

async function exerciseSlidesWheelNavigation(client, pageCount) {
  if (pageCount < 3) {
    return { slidesWheelNavigation: false }
  }
  const target = await evaluateCdp(client, `(() => {
    const surface = document.querySelector('.documentSurface')
    if (!(surface instanceof HTMLElement)) {
      throw new Error('Missing Slides document surface before wheel navigation')
    }
    const pageIndex = Number(surface.dataset.slidesPageIndex)
    const bounds = surface.getBoundingClientRect()
    const direction = pageIndex <= ${pageCount - 3} ? 1 : -1
    return {
      direction,
      pageIndex,
      x: bounds.left + bounds.width * 0.6,
      y: bounds.top + bounds.height * 0.5
    }
  })()`)
  const dispatchWheel = (deltaY) => client.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: target.x,
    y: target.y,
    deltaX: 0,
    deltaY
  })

  await dispatchWheel(target.direction * 80)
  await new Promise((resolve) => setTimeout(resolve, 40))
  await dispatchWheel(target.direction * 12)
  await new Promise((resolve) => setTimeout(resolve, 150))
  await dispatchWheel(target.direction * 80)

  const expectedPageIndex = target.pageIndex + target.direction * 2
  await waitForCdpValue(
    client,
    `Number(document.querySelector('.documentSurface')
      ?.getAttribute('data-slides-page-index')) === ${expectedPageIndex}`,
    {
      timeoutMs: 2_000,
      description: 'two rate-limited Slides wheel page actions'
    }
  )
  return {
    slidesWheelNavigation: true,
    slidesWheelStartPageIndex: target.pageIndex,
    slidesWheelEndPageIndex: expectedPageIndex
  }
}

function createSlidesArrowNavigationResult(visitedPages, sourceLensReached) {
  return {
    slidesModeArrowFocusRetained: true,
    slidesModeArrowVisitedPages: visitedPages.size,
    slidesModeArrowSourceLensReached: sourceLensReached
  }
}

async function moveSlidesCaret(client, key, selection) {
  if (await sourceEditingSurfaceHasFocus(client)) {
    await waitForSourceEditingSurfaceFocus(client)
    return {
      selection,
      sourceLensReached: true
    }
  }

  await dispatchKey(client, {
    key,
    code: key,
    windowsVirtualKeyCode: key === 'ArrowUp' ? 38 : 40
  })
  try {
    const result = await waitForCdpValue(
      client,
      `(() => {
        const sourceLens = document.querySelector(
          '[data-testid="source-lens"]'
        )
        if (
          sourceLens instanceof HTMLElement &&
          document.activeElement instanceof Node &&
          sourceLens.contains(document.activeElement)
        ) {
          return { kind: 'source-lens' }
        }
        const range =
          window.__tylinaBenchmark.events.at(-1)?.detail?.selectedSourceRange
        if (
          !range ||
          (
            range.start.offset === ${selection.start} &&
            range.end.offset === ${selection.end}
          )
        ) {
          return null
        }
        return {
          kind: 'selection',
          start: range.start.offset,
          end: range.end.offset
        }
      })()`,
      {
        timeoutMs: 3_000,
        description: `${key} to move the real Slides caret`
      }
    )
    return result.kind === 'source-lens'
      ? { selection, sourceLensReached: true }
      : {
          selection: { start: result.start, end: result.end },
          sourceLensReached: false,
          atBoundary: false
        }
  } catch (error) {
    if (await hasStableSlidesBoundaryFeedback(client, selection)) {
      return {
        selection,
        sourceLensReached: false,
        atBoundary: true
      }
    }
    const diagnostic = await evaluateCdp(client, `(() => ({
      activeTag: document.activeElement?.tagName ?? null,
      activeTestId:
        document.activeElement?.getAttribute?.('data-testid') ?? null,
      activeClassName:
        document.activeElement?.getAttribute?.('class') ?? null,
      activeConnected: document.activeElement?.isConnected ?? null,
      activeOuterHtml: document.activeElement?.outerHTML?.slice(0, 240) ?? null,
      slidesPageIndex:
        document.querySelector('.documentSurface')?.dataset.slidesPageIndex ?? null,
      inputCount: document.querySelectorAll(
        'textarea[data-testid="document-input-bridge"]'
      ).length,
      textareas: [...document.querySelectorAll('textarea')].map((textarea) => ({
        className: textarea.className,
        testId: textarea.dataset.testid ?? null,
        connected: textarea.isConnected
      })),
      keyEvents: window.__tylinaSlidesKeyEvents?.slice(-8) ?? [],
      stateEvents: window.__tylinaBenchmark.events.slice(-8).map(({ detail }) => ({
        sourceRevision: detail.sourceRevision,
        previewSourceRevision: detail.previewSourceRevision,
        compileStatus: detail.compileStatus,
        activeEditingSurface: detail.activeEditingSurface,
        selectedRange: detail.selectedSourceRange
          ? [
              detail.selectedSourceRange.start.offset,
              detail.selectedSourceRange.end.offset
            ]
          : null,
        renderedPositions: detail.selectedRenderedPositions.length,
        renderedSelectionBoxes: detail.selectedRenderedSelectionBoxes.length
      }))
    }))()`)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}: ` +
      JSON.stringify(diagnostic)
    )
  }
}

function hasStableSlidesBoundaryFeedback(client, selection) {
  return evaluateCdp(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const range = detail?.selectedSourceRange
    const caret = document.querySelector(
      '[data-testid="source-caret"][data-primary="true"]'
    )
    const caretPulse = caret?.querySelector('.sourceCaretPulse')
    const selectionBox = document.querySelector(
      '[data-testid="source-selection-box"][data-primary="true"]'
    )
    const caretRect = caret?.getBoundingClientRect()
    const pulseRect = caretPulse?.getBoundingClientRect()
    const selectionRect = selectionBox?.getBoundingClientRect()
    const visibleFeedback = Boolean(
      (
        caretRect && pulseRect &&
        caretRect.height > 0 && pulseRect.width > 0
      ) ||
      (
        selectionRect &&
        selectionRect.width > 0 && selectionRect.height > 0
      )
    )
    return Boolean(
      detail?.activeEditingSurface === 'document' &&
      detail.compileError === null &&
      range?.start.offset === ${selection.start} &&
      range.end.offset === ${selection.end} &&
      visibleFeedback
    )
  })()`)
}

function sourceEditingSurfaceHasFocus(client) {
  return evaluateCdp(client, `(() => {
    const active = document.activeElement
    if (!(active instanceof Element)) return false
    const surface = active.closest(
      '.documentPreambleArea, [data-testid="source-lens"]'
    )
    return surface instanceof HTMLElement &&
      surface.checkVisibility({ contentVisibilityAuto: true })
  })()`)
}

async function waitForSourceEditingSurfaceFocus(client) {
  await waitForCdpValue(
    client,
    `(() => {
      const active = document.activeElement
      if (!(active instanceof Element)) return false
      const surface = active.closest(
        '.documentPreambleArea, [data-testid="source-lens"]'
      )
      return surface instanceof HTMLElement &&
        surface.checkVisibility({ contentVisibilityAuto: true })
    })()`,
    {
      timeoutMs: 3_000,
      description: 'source editing surface to retain focus during Slides navigation'
    }
  )
}

async function readSlidesPageIndexWithFocusedDocument(client) {
  try {
    return await waitForCdpValue(
      client,
      `(() => {
        const input = document.querySelector(
          'textarea[data-testid="document-input-bridge"]'
        )
        const surface = document.querySelector(
          '[data-testid="document-preview"]'
        )
        const active = document.activeElement
        const sourceSurface = active instanceof Element
          ? active.closest('.documentPreambleArea, .sourceLens')
          : null
        const sourceSurfaceVisible =
          sourceSurface?.checkVisibility({ contentVisibilityAuto: true }) === true
        if (
          active !== surface &&
          (!(input instanceof HTMLTextAreaElement) || active !== input) &&
          !sourceSurfaceVisible
        ) {
          return null
        }
        return surface?.dataset.slidesPageIndex
      })()`,
      {
        timeoutMs: 1_000,
        description: 'Slides arrow navigation to retain Document-owned focus'
      }
    )
  } catch (error) {
    const diagnostic = await evaluateCdp(client, `(() => {
      const active = document.activeElement
      const inputs = [...document.querySelectorAll(
        'textarea[data-testid="document-input-bridge"]'
      )]
      const sourceSurface = active instanceof Element
        ? active.closest('.documentPreambleArea, .sourceLens')
        : null
      return {
        activeTag: active?.tagName ?? null,
        activeTestId: active?.getAttribute?.('data-testid') ?? null,
        activeClass: active?.getAttribute?.('class') ?? null,
        sourceSurfaceClass: sourceSurface?.getAttribute('class') ?? null,
        sourceSurfaceVisible:
          sourceSurface?.checkVisibility({ contentVisibilityAuto: true }) ?? null,
        inputCount: inputs.length,
        inputPages: inputs.map((input) =>
          input.closest('.typst-page')?.getAttribute('data-page-number') ?? null
        ),
        slidesPageIndex:
          document.querySelector('.documentSurface')?.dataset.slidesPageIndex ?? null
      }
    })()`)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}: ` +
      JSON.stringify(diagnostic)
    )
  }
}
