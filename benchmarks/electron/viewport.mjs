import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { evaluateCdp, waitForCdpValue } from './cdp-client.mjs'

export async function measureMultiPageViewport(
  client,
  sampleCount,
  { fixtureId, screenshotDirectory } = {}
) {
  const pageCount = await evaluateCdp(
    client,
    "document.querySelectorAll('.typst-page').length"
  )
  if (pageCount < 2) {
    const slidesMode = await measureSlidesMode(client, {
      fixtureId,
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

async function measureSlidesMode(client, { fixtureId, screenshotDirectory }) {
  const startedAt = await evaluateCdp(client, 'performance.now()')
  await toggleSlidesMode(client)
  await waitForCdpValue(
    client,
    `document.querySelector('.documentSurface')?.dataset.slidesMode === 'true'`,
    { timeoutMs: 3_000, description: 'Slides Mode to open' }
  )
  const currentPageVisible = await evaluateCdp(client, `(() => {
    const surface = document.querySelector('.documentSurface')
    const pageIndex = surface?.dataset.slidesPageIndex
    const page = document.querySelector(
      \`.typst-page[data-page-number="\${pageIndex}"]\`
    )
    return page?.checkVisibility({ contentVisibilityAuto: true }) === true
  })()`)
  const openedAt = await evaluateCdp(client, 'performance.now()')
  if (screenshotDirectory) {
    await captureViewportScreenshot(
      client,
      screenshotDirectory,
      `${fixtureId ?? 'fixture'}-slides-mode.png`
    )
  }
  await toggleSlidesMode(client)
  await waitForCdpValue(
    client,
    `document.querySelector('.documentSurface')?.dataset.slidesMode === 'false'`,
    { timeoutMs: 3_000, description: 'Slides Mode to close' }
  )
  return {
    slidesModeOpenMs: openedAt - startedAt,
    slidesModePageVisible: currentPageVisible
  }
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
