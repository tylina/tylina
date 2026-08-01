import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import { dispatchKey } from './source-interactions.mjs'

export async function measureMultiPageViewport(
  client,
  sampleCount,
  { fixtureId, onSlidesModeCheckpoint, screenshotDirectory } = {}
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
      screenshotDirectory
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
    screenshotDirectory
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

async function measureSlidesMode(
  client,
  { fixtureId, onSlidesModeCheckpoint, pageCount, screenshotDirectory }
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
    ? await verifyCustomSlideConstructorAndUndo(client)
    : {}
  if (fixtureId === 'touying') {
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
  return {
    slidesModeOpenMs: openedAt - startedAt,
    slidesModePageVisible: currentPageVisible,
    ...customConstructor,
    ...arrowNavigation
  }
}

async function verifyCustomSlideConstructorAndUndo(client) {
  const initial = await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const add = document.querySelector('.slidesSidebarAdd')
      const thumbnails = document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      )
      if (!detail || !(add instanceof HTMLButtonElement) || add.disabled) return null
      return {
        baseRevision: detail.sourceRevision,
        pageCount: thumbnails.length
      }
    })()`,
    { timeoutMs: 5_000, description: 'custom slide constructor entry point' }
  )
  const startedAt = await evaluateCdp(client, `(() => {
    const add = document.querySelector('.slidesSidebarAdd')
    if (!(add instanceof HTMLButtonElement)) throw new Error('Missing new-slide button')
    const startedAt = performance.now()
    add.click()
    return startedAt
  })()`)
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
      const button = [...document.querySelectorAll(
        '.slidesSidebarInsertMenu button[role="menuitem"]'
      )].find((candidate) => candidate.textContent?.trim() === 'canvas')
      return button instanceof HTMLButtonElement && !button.disabled
        ? performance.now()
        : null
    })()`,
    { timeoutMs: 20_000, description: 'compiled custom slide constructor' }
  )
  await evaluateCdp(client, `(() => {
    const button = [...document.querySelectorAll(
      '.slidesSidebarInsertMenu button[role="menuitem"]'
    )].find((candidate) => candidate.textContent?.trim() === 'canvas')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing compiled canvas constructor')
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
    slidesCustomConstructorDiscoveryMs: readyAt - startedAt,
    slidesCustomConstructorRoundTrip: true
  }
}

async function verifySlideReorderAndUndo(client) {
  const initial = await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-movable="true"]'
      )]
      const distinct = thumbnails.filter((thumbnail, index) =>
        thumbnails.findIndex((candidate) =>
          candidate.dataset.logicalSlideIndex ===
            thumbnail.dataset.logicalSlideIndex
        ) === index
      )
      if (!detail || distinct.length < 2) return null
      const bounds = distinct[0].getBoundingClientRect()
      return {
        baseRevision: detail.sourceRevision,
        firstTitle: distinct[0].querySelector(
          '.slidesSidebarThumbnailTitle'
        )?.textContent?.trim() ?? '',
        secondTitle: distinct[1].querySelector(
          '.slidesSidebarThumbnailTitle'
        )?.textContent?.trim() ?? '',
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2
      }
    })()`,
    { timeoutMs: 5_000, description: 'two provider-owned slides for reorder' }
  )
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: initial.x,
    y: initial.y,
    button: 'right',
    buttons: 2,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: initial.x,
    y: initial.y,
    button: 'right',
    buttons: 0,
    clickCount: 1
  })
  const moveButton = await waitForCdpValue(
    client,
    `(() => {
      const button = document.querySelector(
        '.slidesSidebarContextMenu button[data-action="move-later"]'
      )
      if (!(button instanceof HTMLButtonElement) || button.disabled) return null
      const bounds = button.getBoundingClientRect()
      return {
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2
      }
    })()`,
    { timeoutMs: 3_000, description: 'enabled move-later slide action' }
  )
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: moveButton.x,
    y: moveButton.y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: moveButton.x,
    y: moveButton.y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
  await waitForSlideOrder(client, {
    revision: initial.baseRevision + 1,
    firstTitle: initial.secondTitle,
    secondTitle: initial.firstTitle,
    description: 'slide reorder to compile and update thumbnails'
  })
  await focusDocumentHistoryOwner(client)
  await dispatchKey(client, {
    key: 'z',
    code: 'KeyZ',
    windowsVirtualKeyCode: 90,
    modifiers: process.platform === 'darwin' ? 4 : 2
  })
  await waitForSlideOrder(client, {
    revision: initial.baseRevision + 2,
    firstTitle: initial.firstTitle,
    secondTitle: initial.secondTitle,
    description: 'slide reorder Undo to restore the original deck'
  })
}

async function focusDocumentHistoryOwner(client) {
  await evaluateCdp(client, `(() => {
    const owner = document.querySelector(
      'textarea[data-testid="document-input-bridge"]'
    ) ?? document.querySelector('[data-testid="document-preview"]')
    if (!(owner instanceof HTMLElement)) {
      throw new Error('Missing Document history owner')
    }
    owner.focus({ preventScroll: true })
  })()`)
  await waitForCdpValue(
    client,
    `document.activeElement === document.querySelector(
      'textarea[data-testid="document-input-bridge"]'
    ) || document.activeElement === document.querySelector(
      '[data-testid="document-preview"]'
    )`,
    { timeoutMs: 3_000, description: 'Document history owner focus' }
  )
}

function waitForSlideOrder(
  client,
  { revision, firstTitle, secondTitle, description }
) {
  return waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-movable="true"]'
      )]
      const distinct = thumbnails.filter((thumbnail, index) =>
        thumbnails.findIndex((candidate) =>
          candidate.dataset.logicalSlideIndex ===
            thumbnail.dataset.logicalSlideIndex
        ) === index
      )
      const titles = distinct.map((thumbnail) =>
        thumbnail.querySelector('.slidesSidebarThumbnailTitle')
          ?.textContent?.trim() ?? ''
      )
      return detail?.sourceRevision === ${revision} &&
        detail.compileStatus === 'success' &&
        detail.previewSourceRevision === detail.sourceRevision +
          (detail.compileInputVariant === 'canonical' ? 0 : 1) &&
        titles[0] === ${JSON.stringify(firstTitle)} &&
        titles[1] === ${JSON.stringify(secondTitle)}
    })()`,
    { timeoutMs: 20_000, description }
  )
}

async function verifySlidesWorkspace(client, { fixtureId, pageCount }) {
  const initial = await waitForCdpValue(
    client,
    `(() => {
      const surface = document.querySelector('.documentSurface')
      const sidebar = document.querySelector('[data-testid="slides-sidebar"]')
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      )]
      const currentPageIndex = surface?.dataset.slidesPageIndex
      const active = thumbnails.find(
        (thumbnail) => thumbnail.getAttribute('aria-current') === 'page'
      )
      if (
        !(sidebar instanceof HTMLElement) ||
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

  if (fixtureId === 'touying') {
    await waitForCdpValue(
      client,
      `(() => {
        const notes = document.querySelector(
          '[data-testid="slides-speaker-notes"]'
        )
        const add = document.querySelector('.slidesSidebarAdd')
        return notes instanceof HTMLElement &&
          add instanceof HTMLButtonElement && !add.disabled
      })()`,
      {
        timeoutMs: 10_000,
        description: 'Touying slide actions and speaker notes to become available'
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
    if (visitedPages.size > 1 && index >= 5) break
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
          sourceLensReached: false
        }
  } catch (error) {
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
