import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { savedMain, webMenuAction } from './helpers'

const source = `#set page(width: 240mm, height: 135mm, margin: 20mm)
#set text(size: 28pt)
#metadata((pages: ((idx: 0, note: "Introduce the first idea."), (idx: 1, note: "Discuss the second idea.")))) <pdfpc-file>
= First idea
An immutable presentation.
#pagebreak()
= Second idea
The final page.`

async function openDeck(page: Page, contents = source) {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('/')
  await page.getByTestId('document-input-bridge').waitFor()
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await chooser).setFiles({ name: 'Presentation.typ', mimeType: 'text/plain', buffer: Buffer.from(contents) })
  await expect.poll(() => savedMain(page)).toBe(contents)
  await expect(page.locator('.typst-doc').first()).toBeVisible()
}

for (const { lane, cancelVia } of [
  { lane: 'pages', cancelVia: 'presenter' }, { lane: 'notes', cancelVia: 'presenter' }, { lane: 'notes', cancelVia: 'engine' }
] as const) test(`${cancelVia} cancellation releases a silent ${lane} worker and permits real presentation and editing again`, async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    const Base = Worker
    Object.assign(window, { stopPresenterLane: null, stoppedPresenterLane: null, cancelledPresenterWorkers: 0 })
    window.Worker = class extends Base {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        const send = this.postMessage.bind(this)
        this.postMessage = (message: any) => {
          const state = window as any
          const lane = message.query?.kind === 'compileToSvgPages' ? 'pages'
            : message.method === 'workspace/executeCommand' && message.params?.command === 'tinymist.exportQuery' ? 'notes' : null
          if (lane && lane === state.stopPresenterLane) {
            state.stopPresenterLane = null
            state.stoppedPresenterLane = lane
            // Silent real Worker failure leaves its owner awaiting a response, without manufacturing a tool result.
            Base.prototype.terminate.call(this)
          } else send(message)
        }
      }
      terminate() { (window as any).cancelledPresenterWorkers++; super.terminate() }
    }
  })
  await openDeck(page)
  let popup = page.waitForEvent('popup')
  await page.keyboard.press('F5')
  const originalAudience = await popup
  await expect(page.getByTestId('presenter-speaker')).toBeVisible({ timeout: 60_000 })
  await page.bringToFront()
  await page.keyboard.press('Escape')
  await expect.poll(() => originalAudience.isClosed()).toBe(true)
  await page.evaluate((lane) => { Object.assign(window, { stopPresenterLane: lane, cancelledPresenterWorkers: 0 }) }, lane)
  popup = page.waitForEvent('popup')
  await page.keyboard.press('F5')
  const failedAudience = await popup
  await expect.poll(() => page.evaluate(() => (window as any).stoppedPresenterLane)).toBe(lane)
  await expect(page.getByTestId('engine-operation')).toBeVisible({ timeout: 10_000 })
  await page.bringToFront()
  if (cancelVia === 'engine') {
    await page.getByRole('button', { name: 'Cancel', exact: true }).focus()
    await page.keyboard.press('Tab')
    const cancelEngine = page.getByTestId('engine-operation').getByRole('button')
    await expect(cancelEngine).toBeFocused()
    await page.screenshot({ path: '../../.benchmarks/web-presenter-engine-progress.png' })
    await cancelEngine.click({ timeout: 10_000 })
  }
  else await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByTestId('engine-operation')).toHaveCount(0)
  await expect.poll(() => failedAudience.isClosed()).toBe(true)
  await expect(page.getByRole('dialog', { name: 'Presentation', exact: true })).toBeHidden()
  expect(await page.evaluate(() => (window as any).cancelledPresenterWorkers)).toBeGreaterThan(0)
  popup = page.waitForEvent('popup')
  await page.keyboard.press('F5')
  const recoveredAudience = await popup
  await expect(page.getByTestId('presenter-speaker')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('.presenterNotes')).toContainText('Introduce the first idea.')
  await page.bringToFront()
  await page.keyboard.press('Escape')
  await expect.poll(() => recoveredAudience.isClosed()).toBe(true)
  await page.locator('#web-toolbar').getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 120, y: 15 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\nHuman editing after cancellation.')
  await expect.poll(() => savedMain(page)).toBe(source + '\nHuman editing after cancellation.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await expect(page.locator('.typst-doc').first()).toBeVisible()
  await page.screenshot({ path: `../../.benchmarks/web-presenter-${lane}-cancel-recovered.png` })
  expect(errors).toEqual([])
})

test('invalid notes report a recoverable error, while a document without notes presents normally', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const invalid = '#metadata((pages: ((idx: 0, note: 42),))) <pdfpc-file>\n= A page'
  await openDeck(page, invalid)
  let popup = page.waitForEvent('popup')
  await page.keyboard.press('F5')
  const rejectedAudience = await popup
  await expect(page.getByRole('alert')).toContainText('Speaker notes contain an invalid physical page or note.')
  await expect.poll(() => rejectedAudience.isClosed()).toBe(true)
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeEnabled()
  expect(await savedMain(page)).toBe(invalid)
  await page.screenshot({ path: '../../.benchmarks/web-presenter-notes-error.png' })
  await page.keyboard.press('Escape')
  await page.locator('#web-toolbar').getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 120, y: 15 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
  await page.keyboard.insertText('= A presentation without notes')
  await expect.poll(() => savedMain(page)).toBe('= A presentation without notes')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  popup = page.waitForEvent('popup')
  await page.keyboard.press('F5')
  const audience = await popup
  await expect(page.getByTestId('presenter-speaker')).toBeVisible({ timeout: 60_000 })
  await expect(audience.getByAltText('Slide 1')).toBeVisible()
  await page.bringToFront()
  await page.screenshot({ path: '../../.benchmarks/web-presenter-without-notes.png' })
  await page.keyboard.press('Escape')
  await expect.poll(() => audience.isClosed()).toBe(true)
  expect(errors).toEqual([])
})

test('real presenter shares physical pages and notes across two windows with fullscreen, focus and clean shutdown', async ({ page }) => {
  await openDeck(page)
  const popup = page.waitForEvent('popup')
  await webMenuAction(page, 'Display', 'Presenter Mode')
  const audience = await popup
  const speaker = page.getByTestId('presenter-speaker')
  await expect(speaker).toBeVisible({ timeout: 60_000 })
  await expect(audience.getByAltText('Slide 1')).toBeVisible()
  expect(await audience.evaluate(() => window.opener === null && !('tylina' in window))).toBe(true)
  await expect(speaker.locator('.presenterNotes')).toContainText('Introduce the first idea.')
  await page.bringToFront()
  await expect.poll(() => speaker.evaluate((element) => element.closest('[role="dialog"]')?.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('g')
  await expect(page.getByRole('spinbutton', { name: 'Go to slide' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('spinbutton', { name: 'Go to slide' })).toBeHidden()
  await expect(speaker).toBeVisible()
  await page.keyboard.press('End')
  await expect(audience.getByAltText('Slide 2')).toBeVisible()
  await expect(speaker.locator('.presenterNotes')).toContainText('Discuss the second idea.')
  await audience.bringToFront()
  await audience.keyboard.press('g')
  await audience.getByRole('spinbutton', { name: 'Go to slide' }).fill('1')
  await audience.getByRole('button', { name: 'Go', exact: true }).click()
  await expect(speaker.locator('.presenterSpeakerStatus')).toContainText('1 / 2')
  await audience.getByRole('button', { name: 'Enter full screen' }).click()
  await expect.poll(() => audience.evaluate(() => Boolean(document.fullscreenElement))).toBe(true)
  await expect(speaker.locator('.presenterSpeakerStatus')).toContainText('Audience fullscreen')
  await audience.keyboard.press('f')
  await expect.poll(() => audience.evaluate(() => Boolean(document.fullscreenElement))).toBe(false)
  expect(await savedMain(page)).toBe(source)
  await page.bringToFront()
  await page.screenshot({ path: '../../.benchmarks/web-presenter-speaker.png' })
  await audience.screenshot({ path: '../../.benchmarks/web-presenter-audience.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => speaker.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  await expect(speaker.locator('.presenterNotes')).toBeInViewport()
  await page.screenshot({ path: '../../.benchmarks/web-presenter-narrow.png' })
  await page.keyboard.press('Escape')
  await expect(speaker).toBeHidden()
  await expect.poll(() => audience.isClosed()).toBe(true)
  await expect(page.getByRole('button', { name: 'Main menu', exact: true })).toBeFocused()
  expect(await savedMain(page)).toBe(source)
})

test('a blocked popup reports a retry and closing an audience returns to the editor', async ({ page }) => {
  await openDeck(page)
  await page.evaluate(() => {
    const original = window.open
    window.open = () => { window.open = original; return null }
  })
  await page.keyboard.press('F5')
  await expect(page.getByRole('alert')).toContainText('Allow pop-up windows for Tylina')
  const popup = page.waitForEvent('popup')
  await page.getByRole('button', { name: 'Try again' }).click()
  const audience = await popup
  await expect(page.getByTestId('presenter-speaker')).toBeVisible({ timeout: 60_000 })
  await audience.close()
  await expect(page.getByRole('dialog', { name: 'Presentation', exact: true })).toBeHidden()
  expect(await savedMain(page)).toBe(source)
})

test('an audience that cannot load reports a bounded error and remains retryable', async ({ page }) => {
  await openDeck(page)
  await page.clock.install()
  await page.route('**/presenter.html', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Unresponsive audience</title>' }))
  const popup = page.waitForEvent('popup')
  await webMenuAction(page, 'Display', 'Presenter Mode')
  const audience = await popup
  await expect(page.getByRole('status').filter({ hasText: 'Preparing presentation' })).toBeVisible()
  await page.clock.fastForward(46_000)
  await expect(page.getByRole('alert')).toContainText('audience window')
  await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled()
  await expect.poll(() => audience.isClosed()).toBe(true)
  await page.keyboard.press('Escape')
  expect(await savedMain(page)).toBe(source)
})


test('Agent presenter commands honor browser gestures, navigate and isolate replaced presentations', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/presenter-host', (route) => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>' }))
  await page.goto('/presenter-host')
  const sdk = process.env.TYLINA_WEB_PRODUCTION === '1' ? '/tylina-embed.js'
    : `/@fs/${fileURLToPath(new URL('../../../../packages/embed/src/index.ts', import.meta.url))}`
  await page.evaluate(async ({ sdk, source }) => {
    const { createTylinaEditor } = await import(/* @vite-ignore */ sdk)
    Object.assign(window, { presentationEditor: await createTylinaEditor(document.getElementById('editor'), {
      editorUrl: '/embed.html', locale: 'en', tools: true,
      workspace: { name: 'Presentations', mainFile: 'main.typ', files: { 'main.typ': source, 'second.typ': '= Replacement presentation' } },
      async onSave() {}
    }) })
  }, { sdk, source })
  const frame = page.frameLocator('#editor iframe')
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  const control = (args: object) => page.evaluate(async (args) => (window as any).presentationEditor.callTool('tylina', { command: 'presenter', args }), args)
  const waiting = (await control({ action: 'start', page: 2 })).structuredContent
  expect(waiting.stage).toBe('user-action-required')
  await expect(frame.getByRole('button', { name: 'Start presentation', exact: true })).toBeVisible()
  expect(page.context().pages()).toHaveLength(1)
  await page.screenshot({ path: '../../.benchmarks/web-agent-presenter-start.png' })
  const popup = page.waitForEvent('popup')
  await frame.getByRole('button', { name: 'Start presentation', exact: true }).click()
  const audience = await popup
  await expect(frame.getByTestId('presenter-speaker')).toBeVisible()
  await expect(audience.getByAltText('Slide 2')).toBeVisible()
  expect((await control({ action: 'state' })).structuredContent).toMatchObject({ stage: 'active', operationId: waiting.operationId, page: 2, pageCount: 2 })
  await control({ action: 'jump', operationId: waiting.operationId, page: 1 })
  await expect(audience.getByAltText('Slide 1')).toBeVisible()
  const result = await page.evaluate(async () => (window as any).presentationEditor.callTool('tylina', {
    command: 'document.setMain', args: { file: 'second.typ' }
  }))
  expect(result.isError).not.toBe(true)
  await expect(frame.getByTestId('presenter-speaker')).toBeHidden()
  await expect.poll(() => audience.isClosed()).toBe(true)
  await expect(frame.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  const next = (await control({ action: 'start' })).structuredContent
  expect(next.stage).toBe('user-action-required')
  expect(next.operationId).not.toBe(waiting.operationId)
  await expect(control({ action: 'stop', operationId: waiting.operationId })).rejects.toThrow('presentation changed')
  const nextPopup = page.waitForEvent('popup')
  await frame.getByRole('button', { name: 'Start presentation', exact: true }).click()
  const nextAudience = await nextPopup
  await expect(frame.getByTestId('presenter-speaker')).toBeVisible()
  await expect(frame.locator('.presenterSpeakerStatus')).toContainText('1 / 1')
  await expect(nextAudience.getByAltText('Slide 1')).toBeVisible()
  await page.bringToFront()
  await page.screenshot({ path: '../../.benchmarks/web-presenter-main-change.png' })
  expect((await control({ action: 'stop', operationId: next.operationId })).structuredContent.stage).toBe('idle')
  await expect.poll(() => nextAudience.isClosed()).toBe(true)
  await expect(frame.getByTestId('presenter-speaker')).toBeHidden()
  await page.evaluate(() => (window as any).presentationEditor.dispose())
  expect(errors).toEqual([])
})
