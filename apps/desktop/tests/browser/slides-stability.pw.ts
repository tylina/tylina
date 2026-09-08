import { writeFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import { savedMain, webMenuAction } from './helpers'
import { observeDocumentNavigation } from './fixtures/navigation-observer'

for (const { variant, delayMs } of [{ variant: 'canvas', delayMs: 0 }, { variant: 'rich', delayMs: 0 },
  { variant: 'rich', delayMs: 500 }]) test(`Aurora Borealis ${variant}${delayMs ? ' with delayed hits' : ''} stays editable across repeated document selections`, async ({ page }, info) => {
  test.setTimeout(180_000)
  page.setDefaultTimeout(12_000)
  await page.addInitScript(() => {
    localStorage.setItem('tylina.locale', 'en')
    localStorage.setItem('tylina.getting-started.acknowledged', 'true')
    const events: unknown[] = []
    Object.assign(window, { compilerEvents: events })
    const Base = Worker
    window.Worker = class extends Base {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        const name = options?.name ?? String(url), start = performance.now()
        const pending = new Map<number, { kind: string; at: number }>()
        events.push({ name, event: 'start', at: start })
        this.addEventListener('message', ({ data }) => {
          if (data?.type) return
          if (data?.id === undefined) return
          const sent = pending.get(data.id)
          events.push({ name, event: 'response', ...sent, duration: sent ? performance.now() - sent.at : null, error: data.error })
          pending.delete(data.id)
        })
        this.addEventListener('error', (event) => events.push({ name, event: 'error', error: event.message }))
        const send = this.postMessage.bind(this)
        this.postMessage = (data: any) => {
          if (data?.id !== undefined && data?.type !== 'workspace-files') {
            const item = { kind: data.query?.kind ?? data.method, query: data.query, at: performance.now() };
            pending.set(data.id, item); events.push({ name, event: 'request', ...item, id: data.id })
          }
          send(data)
        }
      }
    }
  })
  const navigation = await observeDocumentNavigation(page, delayMs,
    ['documentTargetForHit', 'resolveSourceRangeForHit'], 600)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.goto('./')
    await page.getByTestId('document-input-bridge').waitFor()
    await webMenuAction(page, 'Templates', 'Browse templates…')
    const gallery = page.getByRole('dialog', { name: 'Templates', exact: true })
    await gallery.getByPlaceholder('Search templates').fill('Aurora Borealis')
    const card = gallery.locator('.templateGalleryCard').filter({ has: page.locator(`[data-template-card-favorite="tylina:slides/${variant}/aurora-borealis@4.0"]`) })
    await card.locator('.templateGalleryCardMain').click()
    await gallery.getByRole('button', { name: 'Open as Draft', exact: true }).click()
    await expect(gallery).toBeHidden()
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
    await page.locator('#web-toolbar').getByRole('button', { name: 'Slides', exact: true }).click()
    const slides = page.getByTestId('slides-sidebar')
    await expect(slides.getByRole('option').nth(2)).toBeVisible()
    await slides.getByRole('option').nth(2).click()
    if (variant === 'canvas') {
      // Reproduce the expensive selection immediately after a real formatting edit.
      const first = (await page.locator('.typstPage').filter({ visible: true }).first().boundingBox())!
      await page.mouse.move(first.x + first.width * 0.25, first.y + first.height * 0.32)
      await page.mouse.down()
      await page.mouse.move(first.x + first.width * 0.25 + 90, first.y + first.height * 0.32 + 15, { steps: 8 })
      await page.mouse.up()
      await page.getByTestId('document-selection-toolbar').getByRole('button', { name: 'Highlight', exact: true }).click()
      await expect.poll(() => savedMain(page)).toContain('#highlight[')
      await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 5_000 })
    }
    for (let i = 0; i < 24; i++) {
      const visible = page.locator('.typstPage').filter({ visible: true }).first()
      const box = (await visible.boundingBox())!
      const x = box.x + box.width * (0.25 + (i % 3) * 0.19), y = box.y + box.height * (0.32 + (i % 4) * 0.1)
      await page.mouse.click(x, y, { clickCount: i % 2 === 0 ? 2 : 1 })
      if (i % 3 === 0) {
        await page.mouse.move(x, y); await page.mouse.down()
        await page.mouse.move(x + 90, y + 15, { steps: 8 }); await page.mouse.up()
      }
    }
    await page.keyboard.press('Escape')
    const editable = (await page.locator('.typstPage').filter({ visible: true }).first().boundingBox())!
    const textPoint = await page.locator('.typst-text').evaluateAll((elements, pageBox) => {
      const box = elements.map((element) => element.getBoundingClientRect()).find((box) =>
        box.width > 12 && box.x > pageBox.x && box.x < pageBox.x + pageBox.width * 0.5 &&
        box.y > pageBox.y + pageBox.height * 0.35 && box.y < pageBox.y + pageBox.height * 0.5)
      if (!box) throw new Error('The visible slide has no body text to edit')
      return { x: box.x + Math.min(12, box.width / 2), y: box.y + box.height / 2 }
    }, editable)
    await page.mouse.click(textPoint.x, textPoint.y)
    await page.keyboard.insertText('StableMarker')
    await expect.poll(() => savedMain(page), { timeout: 8_000 }).toContain('StableMarker')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Backspace')
    await expect.poll(() => savedMain(page)).toContain('StableMarke')
    await expect.poll(() => savedMain(page)).not.toContain('StableMarker')
    await page.getByRole('button', { name: 'Split', exact: true }).click()
    await page.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 20 } })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    await page.keyboard.insertText('\n// selection stability\n')
    await expect.poll(() => savedMain(page)).toContain('selection stability')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 20_000 })
    const events = await page.evaluate(() => (window as any).compilerEvents) as { event: string; kind: string; duration?: number }[]
    const selections = events.filter((event) => event.event === 'response' && event.kind === 'sourceRangeToRenderedSelectionBoxes')
    expect(selections.length).toBeGreaterThan(0)
    // Artificial receipt delays prove ordering, not performance of an unmodified engine.
    if (!delayMs) expect(Math.max(...selections.map((event) => event.duration!))).toBeLessThan(2_000)
    expect(errors).toEqual([])
  } finally {
    const inputPath = info.outputPath('aurora-input-trace.json')
    await writeFile(inputPath, JSON.stringify(await navigation()))
    await info.attach('input-trace', { contentType: 'application/json', path: inputPath })
    const path = info.outputPath('aurora-worker-trace.json')
    await writeFile(path, JSON.stringify(await page.evaluate(() => (window as any).compilerEvents)))
    await info.attach('worker-trace', { contentType: 'application/json', path })
    await page.screenshot({ path: `../../.benchmarks/aurora-${variant}${delayMs ? '-delayed' : ''}-selections.png` })
  }
})
