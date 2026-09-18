import { expect, type Page } from '@playwright/test'

const evidencePaintCss = `
  #web-toolbar {
    visibility: hidden !important;
  }

  .typstPreviewStack {
    overflow: visible !important;
  }

  .typstIncrementalSvgRoot {
    left: 0 !important;
    top: 0 !important;
  }

  .typstIncrementalSvgRoot .typst-page {
    contain: none !important;
    content-visibility: visible !important;
  }
`

export async function countRenderedDocumentPages(page: Page): Promise<number> {
  const renderedPages = renderedPageRoot(page)
    .locator(':scope > svg > .typst-page[data-page-number]')
  await expect.poll(() => renderedPages.count()).toBeGreaterThan(0)
  return renderedPages.count()
}

export async function captureRenderedDocumentPages({
  page,
  pageCount,
  pathForPage
}: {
  page: Page
  pageCount: number
  pathForPage: (pageIndex: number) => string
}): Promise<Array<{ pageIndex: number; path: string; png: Buffer }>> {
  const root = renderedPageRoot(page)
  const svg = root.locator(':scope > svg')
  await expect(svg).toHaveCount(1)
  const renderedPages = svg.locator(':scope > .typst-page[data-page-number]')
  const pageBackgrounds = svg.locator(':scope > .typst-page-inner[data-page-number]')
  await expect(renderedPages).toHaveCount(pageCount)
  await expect(pageBackgrounds).toHaveCount(pageCount)

  // Incremental preview pages use content-visibility so offscreen pages do not
  // normally paint. Evidence capture needs the complete compiled page, not only
  // the viewport-visible part. The style is scoped to the capture and removed
  // before returning; the production rendering policy remains unchanged.
  const paintStyle = await page.addStyleTag({ content: evidencePaintCss })
  const originalSvgViewport = await svg.evaluate((element) => ({
    viewBox: element.getAttribute('viewBox'),
    width: element.getAttribute('width'),
    height: element.getAttribute('height'),
    dataWidth: element.getAttribute('data-width'),
    dataHeight: element.getAttribute('data-height')
  }))
  const originalRootStyle = await root.getAttribute('style')
  const availableViewport = await page.getByTestId('document-preview')
    .evaluate((element) => ({
      width: element.clientWidth,
      height: element.clientHeight
    }))
  expect(availableViewport.width).toBeGreaterThan(1)
  expect(availableViewport.height).toBeGreaterThan(1)
  const captures: Array<{ pageIndex: number; path: string; png: Buffer }> = []
  try {
    for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
      const identity = String(pageIndex)
      const renderedPage = svg.locator(
        `:scope > .typst-page[data-page-number="${identity}"]`
      )
      const pageBackground = svg.locator(
        `:scope > .typst-page-inner[data-page-number="${identity}"]`
      )
      await expect(renderedPage).toHaveCount(1)
      await expect(pageBackground).toHaveCount(1)
      const layout = await renderedPage.evaluate((element) => {
        const numberAttribute = (name: string): number | null => {
          const value = element.getAttribute(name)
          return value === null ? null : Number(value)
        }
        return {
          x: numberAttribute('data-x'),
          y: numberAttribute('data-y'),
          width: numberAttribute('data-page-width'),
          height: numberAttribute('data-page-height')
        }
      })
      if (
        layout.x === null || !Number.isFinite(layout.x) ||
        layout.y === null || !Number.isFinite(layout.y) ||
        layout.width === null || !Number.isFinite(layout.width) || layout.width <= 1 ||
        layout.height === null || !Number.isFinite(layout.height) || layout.height <= 1
      ) {
        throw new Error(`Rendered SVG page ${pageIndex + 1} has invalid page geometry`)
      }
      const pageLayout = {
        x: layout.x,
        y: layout.y,
        width: layout.width,
        height: layout.height
      }
      const captureScale = Math.min(
        availableViewport.width / pageLayout.width,
        availableViewport.height / pageLayout.height
      )
      const captureWidth = Math.max(1, Math.floor(pageLayout.width * captureScale))
      await root.evaluate((element, width) => {
        element.style.setProperty('width', `${width}px`, 'important')
      }, captureWidth)
      await svg.evaluate((element, pageLayout) => {
        element.setAttribute(
          'viewBox',
          `${pageLayout.x} ${pageLayout.y} ${pageLayout.width} ${pageLayout.height}`
        )
        element.setAttribute('width', String(Math.ceil(pageLayout.width)))
        element.setAttribute('height', String(Math.ceil(pageLayout.height)))
        element.setAttribute('data-width', String(pageLayout.width))
        element.setAttribute('data-height', String(pageLayout.height))
      }, pageLayout)
      await svg.scrollIntoViewIfNeeded()
      await waitForTwoPaintFrames(page)

      const pageBounds = await svg.boundingBox()
      expect(pageBounds, `rendered SVG page ${pageIndex + 1} has no paper bounds`)
        .not.toBeNull()
      expect(pageBounds!.width).toBeGreaterThan(1)
      expect(pageBounds!.height).toBeGreaterThan(1)

      const path = pathForPage(pageIndex)
      const png = await svg.screenshot({
        path,
        animations: 'disabled',
        caret: 'hide'
      })
      captures.push({ pageIndex, path, png })
    }
  } finally {
    await root.evaluate((element, style) => {
      if (style === null) element.removeAttribute('style')
      else element.setAttribute('style', style)
    }, originalRootStyle).catch(() => undefined)
    await svg.evaluate((element, attributes) => {
      for (const [name, value] of [
        ['viewBox', attributes.viewBox],
        ['width', attributes.width],
        ['height', attributes.height],
        ['data-width', attributes.dataWidth],
        ['data-height', attributes.dataHeight]
      ] as const) {
        if (value === null) element.removeAttribute(name)
        else element.setAttribute(name, value)
      }
    }, originalSvgViewport).catch(() => undefined)
    await paintStyle.evaluate((element) => {
      element.parentNode?.removeChild(element)
    }).catch(() => undefined)
  }
  return captures
}

function renderedPageRoot(page: Page) {
  return page.getByTestId('document-preview')
    .getByTestId('typst-incremental-svg-root')
}

async function waitForTwoPaintFrames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
}
