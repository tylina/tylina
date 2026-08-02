import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import {
  focusDocumentHistoryOwner,
  verifySlideReorderAndUndo
} from './slides-reorder-interactions.mjs'
import { dispatchKey } from './source-interactions.mjs'

export async function measureMultiPageViewport(
  client,
  sampleCount,
  {
    fixtureId,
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
    onSlidesModeCheckpoint,
    pageCount,
    screenshotDirectory,
    slidesMemoryCycleCount = 1
  }
) {
  const startedAt = await evaluateCdp(client, 'performance.now()')
  await toggleSlidesMode(client)
  await waitForCdpValue(
    client,
    `document.querySelector('.documentSurface')?.dataset.slidesMode === 'true'`,
    { timeoutMs: 3_000, description: 'Slides Mode to open' }
  )
  await verifySlidesWorkspace(client, { fixtureId, pageCount })
  const currentPageVisible = await evaluateCdp(client, `(() => {
    const surface = document.querySelector('.documentSurface')
    const pageIndex = surface?.dataset.slidesPageIndex
    const page = document.querySelector(
      \`.typst-page[data-page-number="\${pageIndex}"]\`
    )
    return page?.checkVisibility({ contentVisibilityAuto: true }) === true
  })()`)
  const arrowNavigation = await exerciseSlidesArrowNavigation(client, pageCount)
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
  if (fixtureId === 'touying') {
    await verifyContextInsertMenuAnchor(client)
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
  return {
    slidesModeOpenMs: openedAt - startedAt,
    slidesModeMemoryCycles: slidesMemoryCycleCount,
    slidesModePageVisible: currentPageVisible,
    ...customConstructor,
    ...arrowNavigation
  }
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
      return detail?.sourceRevision === ${initial.baseRevision + 1} &&
        detail.compileStatus === 'success' &&
        detail.previewSourceRevision === detail.sourceRevision +
          (detail.compileInputVariant === 'canonical' ? 0 : 1) &&
        document.querySelectorAll(
          '.slidesSidebarThumbnail[data-page-index]'
        ).length === ${initial.pageCount + 1}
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

async function verifySlidesWorkspace(client, { fixtureId, pageCount }) {
  const initial = await waitForCdpValue(
    client,
    `(() => {
      const surface = document.querySelector('.documentSurface')
      const sidebar = document.querySelector('[data-testid="slides-sidebar"]')
      const outline = document.querySelector(
        '.workspaceSidebarToolContent[data-tool="outline"][data-slides-mode="true"]'
      )
      const primarySidebarView = document.querySelector(
        '.workspaceSidebarBody'
      )?.dataset.sidebarView
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      )]
      const currentPageIndex = surface?.dataset.slidesPageIndex
      const active = thumbnails.find(
        (thumbnail) => thumbnail.getAttribute('aria-current') === 'page'
      )
      if (
        !(sidebar instanceof HTMLElement) ||
        !(outline instanceof HTMLElement) ||
        !outline.contains(sidebar) ||
        !['workspaces', 'files'].includes(primarySidebarView) ||
        thumbnails.length !== ${pageCount} ||
        !currentPageIndex ||
        active?.dataset.pageIndex !== currentPageIndex
      ) return null
      return {
        currentPageIndex,
        pageIndices: thumbnails.map((thumbnail) => thumbnail.dataset.pageIndex)
      }
    })()`,
    {
      timeoutMs: 5_000,
      description: 'Slides thumbnail workspace to match the active page'
    }
  )

  await waitForCdpValue(
    client,
    `(() => {
      const sidebar = document.querySelector('[data-testid="slides-sidebar"]')
      const active = document.querySelector(
        '.slidesSidebarThumbnail[aria-current="page"]'
      )
      const image = active?.querySelector('.slidesSidebarPageFrame img')
      const addSlot = document.querySelector(
        '.slidesSidebarList > .slidesSidebarAddSlot:last-child'
      )
      if (sidebar?.getAttribute('data-thumbnail-error')) {
        throw new Error(
          'Slides thumbnail failed: ' + sidebar.getAttribute('data-thumbnail-error')
        )
      }
      return sidebar?.getAttribute('data-thumbnail-ready') === 'true' &&
        image instanceof HTMLImageElement && image.src.length > 0 &&
        addSlot instanceof HTMLElement
    })()`,
    { timeoutMs: 10_000, description: 'published per-page thumbnail and end add slot' }
  )
  await waitForCdpValue(
    client,
    `(() => {
      const image = document.querySelector(
        '.slidesSidebarThumbnail[aria-current="page"] .slidesSidebarPageFrame img'
      )
      return image instanceof HTMLImageElement && image.complete &&
        image.naturalWidth > 0 && image.naturalHeight > 0
    })()`,
    { timeoutMs: 10_000, description: 'decoded per-page thumbnail pixels' }
  )

  if (fixtureId === 'touying') {
    await waitForCdpValue(
      client,
      `(() => {
        const notes = document.querySelector(
          '[data-testid="slides-speaker-notes"]'
        )
        const add = document.querySelector('.slidesSidebarAdd')
        const addNote = document.querySelector(
          '.slidesModeControls [data-action="add-speaker-note"]'
        )
        const toggleNotes = document.querySelector(
          '.slidesModeControls [data-action="toggle-speaker-notes"]'
        )
        return notes === null &&
          add instanceof HTMLButtonElement && !add.disabled &&
          addNote instanceof HTMLButtonElement && !addNote.disabled &&
          toggleNotes instanceof HTMLButtonElement &&
          toggleNotes.getAttribute('aria-pressed') === 'true'
      })()`,
      {
        timeoutMs: 10_000,
        description: 'Touying slide and bottom speaker-note actions to become available'
      }
    )
  }

  const targetPageIndex = initial.pageIndices.find(
    (pageIndex) => pageIndex !== initial.currentPageIndex
  )
  if (!targetPageIndex) return
  await evaluateCdp(client, `(() => {
    const target = [...document.querySelectorAll(
      '.slidesSidebarThumbnail[data-page-index]'
    )].find((thumbnail) =>
      thumbnail.dataset.pageIndex === ${JSON.stringify(targetPageIndex)}
    )
    if (!(target instanceof HTMLButtonElement)) {
      throw new Error('Missing target Slides thumbnail')
    }
    target.click()
  })()`)
  await waitForCdpValue(
    client,
    `document.querySelector('.documentSurface')?.dataset.slidesPageIndex === ` +
      `${JSON.stringify(targetPageIndex)}`,
    { timeoutMs: 3_000, description: 'thumbnail click to switch the main slide' }
  )
  await evaluateCdp(client, `(() => {
    const target = [...document.querySelectorAll(
      '.slidesSidebarThumbnail[data-page-index]'
    )].find((thumbnail) =>
      thumbnail.dataset.pageIndex === ${JSON.stringify(initial.currentPageIndex)}
    )
    if (!(target instanceof HTMLButtonElement)) {
      throw new Error('Missing original Slides thumbnail')
    }
    target.click()
  })()`)
  await waitForCdpValue(
    client,
    `document.querySelector('.documentSurface')?.dataset.slidesPageIndex === ` +
      `${JSON.stringify(initial.currentPageIndex)}`,
    { timeoutMs: 3_000, description: 'thumbnail click to restore the active slide' }
  )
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

function createSlidesArrowNavigationResult(visitedPages, sourceLensReached) {
  return {
    slidesModeArrowFocusRetained: true,
    slidesModeArrowVisitedPages: visitedPages.size,
    slidesModeArrowSourceLensReached: sourceLensReached
  }
}

async function moveSlidesCaret(client, key, selection) {
  if (await sourceLensIsOpen(client)) {
    await waitForSourceLensFocus(client)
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

function sourceLensIsOpen(client) {
  return evaluateCdp(
    client,
    `document.querySelector('[data-testid="source-lens"]') instanceof HTMLElement`
  )
}

async function waitForSourceLensFocus(client) {
  await waitForCdpValue(
    client,
    `(() => {
      const sourceLens = document.querySelector('[data-testid="source-lens"]')
      return (
        sourceLens instanceof HTMLElement &&
        document.activeElement instanceof Node &&
        sourceLens.contains(document.activeElement)
      )
    })()`,
    {
      timeoutMs: 3_000,
      description: 'Source Lens to retain focus during Slides arrow navigation'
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
