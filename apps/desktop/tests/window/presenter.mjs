import { _electron as electron, expect } from '@playwright/test'
import electronPath from 'electron'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const temporary = await mkdtemp(join(tmpdir(), 'tylina-presenter-window-'))
const main = join(temporary, 'Presentation.typ')
const source = '#set page(width: 240mm, height: 135mm)\n#metadata((pages: ((idx: 0, note: "Native notes"),))) <pdfpc-file>\n= First\n#pagebreak()\n= Second'
await writeFile(main, source)
let app
try {
  app = await electron.launch({ executablePath: electronPath, args: [join(root, 'apps/desktop'), main],
    env: { ...process.env, TYLINA_USER_DATA_DIR: join(temporary, 'user-data'),
      TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
  })
  const page = await app.firstWindow()
  await expect(page.locator('.typst-doc').first()).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => window.tylina.editorSettings.updateLocale('en'))
  const audienceReady = app.waitForEvent('window')
  await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu().items.flatMap((menu) => menu.submenu?.items ?? [])
    const item = menu.find((item) => item.accelerator === 'F5')
    if (!item?.enabled) throw new Error('Presenter menu is unavailable')
    item.click()
  })
  const audience = await audienceReady
  const speaker = page.getByTestId('presenter-speaker')
  await expect(speaker).toBeVisible({ timeout: 60_000 })
  await expect(speaker.locator('.presenterNotes')).toContainText('Native notes')
  await expect(audience.getByAltText('Slide 1')).toBeVisible()
  const nativeAudience = await app.browserWindow(audience)
  await expect.poll(() => nativeAudience.evaluate((window) => window.isFullScreen())).toBe(true)
  expect(await audience.evaluate(async () => (await window.tylinaPresenter.getSession()).state.audienceFullscreen)).toBe(true)
  await audience.keyboard.press('f')
  await expect.poll(() => nativeAudience.evaluate((window) => window.isFullScreen()), { timeout: 15_000 }).toBe(false)
  await expect.poll(() => audience.evaluate(async () => (await window.tylinaPresenter.getSession()).state.audienceFullscreen)).toBe(false)
  // Two requests arrive before the first macOS transition completes. Each acknowledgement must
  // follow its native event, and the second toggle must operate on the first transition's result.
  const fullscreenResults = await audience.evaluate(async () => {
    const { state } = await window.tylinaPresenter.getSession()
    const request = { sessionId: state.sessionId, command: { kind: 'toggle-fullscreen' } }
    return Promise.all([window.tylinaPresenter.command(request), window.tylinaPresenter.command(request)])
  })
  expect(fullscreenResults.map((state) => state.audienceFullscreen)).toEqual([true, false])
  expect(await nativeAudience.evaluate((window) => window.isFullScreen())).toBe(false)
  await audience.screenshot({ path: join(root, '.benchmarks/electron-presenter-windowed.png') })
  await audience.keyboard.press('End')
  await expect(audience.getByAltText('Slide 2')).toBeVisible()
  await expect(speaker.locator('.presenterSpeakerStatus')).toContainText('2 / 2')
  await audience.keyboard.press('g')
  await expect(audience.getByRole('spinbutton', { name: 'Go to slide' })).toBeFocused()
  await audience.keyboard.press('Escape')
  await expect(audience.getByRole('spinbutton', { name: 'Go to slide' })).toBeHidden()
  await expect(audience.getByAltText('Slide 2')).toBeVisible()
  await audience.keyboard.press('g')
  await audience.getByRole('spinbutton', { name: 'Go to slide' }).fill('1')
  await audience.keyboard.press('Enter')
  await expect(audience.getByAltText('Slide 1')).toBeVisible()
  await page.bringToFront()
  await page.screenshot({ path: join(root, '.benchmarks/electron-presenter.png') })
  await page.keyboard.press('Escape')
  await expect(speaker).toBeHidden()
  await expect.poll(() => audience.isClosed()).toBe(true)
  expect(await readFile(main, 'utf8')).toBe(source)
  console.log('PASS: native presenter, observed fullscreen events, rapid toggles, real notes, physical pages, nested focus, shutdown and unchanged source')
} finally {
  await app?.close()
  await rm(temporary, { recursive: true, force: true })
}
