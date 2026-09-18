import { expect, test } from '@playwright/test'
import { startAgentApi } from './fixtures/agent-api'
import { configureAgent } from './fixtures/agent-product-ui'
import { savedMain, savedWorkspace, webMenuAction } from './helpers'

test('refresh restores the selected browser conversation without connecting to the model', async ({ page }) => {
  const api = await startAgentApi(() => ({ text: 'This conversation stays with the workspace.' }))
  try {
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    await page.goto('./')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    const settings = await configureAgent(page, `${api.baseUrl}restore/`)
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    await page.getByLabel('Ask the Agent to work in this document…', { exact: true }).fill('Keep this conversation visible.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('This conversation stays with the workspace.', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible()
    const original = await savedMain(page)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await settings.locator('[data-settings-category="agent"]').click()
    await settings.getByRole('button', { name: 'Forget key: Browser model', exact: true }).click()
    await settings.locator('.appSettingsClose').click()
    // Reading saved conversations must work even when the provider cannot be reached.
    await page.route(`${api.baseUrl}**`, (route) => route.abort())
    await page.reload()
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    if (!await page.locator('.workspaceAgentSurface').isVisible()) {
      await page.locator('#web-toolbar').getByRole('button', { name: 'Agent', exact: true }).click()
    }
    await expect(page.getByText('This conversation stays with the workspace.', { exact: true })).toBeVisible({ timeout: 10_000 })
    await expect(page.locator('.workspaceAgentIdentity strong')).toHaveText('Keep this conversation visible.')
    expect(api.requests).toHaveLength(1)
    expect(await savedMain(page)).toBe(original)
    await expect(page.getByRole('button', { name: /^API Key/ })).toBeVisible()
    const usage = page.locator('[data-agent-usage-trigger]')
    await expect(usage).toHaveAttribute('aria-label', 'Latest reported request: 20 input, 8 output tokens · 28 reported session tokens')
    await usage.click()
    const details = page.getByRole('dialog', { name: 'API usage', exact: true })
    await expect(details).toContainText('1 / 1')
    await expect(details.getByRole('progressbar')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(usage).toBeFocused()
    const history = page.getByRole('button', { name: 'Previous conversations', exact: true })
    await history.click()
    const conversations = page.getByRole('dialog', { name: 'Previous conversations', exact: true })
    await expect(conversations.getByRole('searchbox')).toBeFocused()
    await expect(conversations).toContainText('Keep this conversation visible.')
    await page.keyboard.press('Escape')
    await expect(history).toBeFocused()
    expect(api.requests).toHaveLength(1)
  } finally { await api.close() }
})

for (const width of [1440, 390]) test(`browser Agent source edits show real compiled external-edit animation at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 })
  const api = await startAgentApi()
  const consoleErrors: string[] = []
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()) })
  try {
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    await page.goto('./')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    // Measure animation of an existing document with its fonts already compiled.
    // Cold font downloads have a separate bounded-planning recovery check below.
    await page.getByRole('complementary', { name: 'Quick start', exact: true }).hover()
    await page.getByTestId('document-input-bridge').focus()
    await page.keyboard.insertText('Before the Agent. 中文。')
    await expect.poll(() => savedMain(page)).toBe('Before the Agent. 中文。')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    const settings = await configureAgent(page, `${api.baseUrl}workspace/`)
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    await page.evaluate(() => {
      const phases: string[] = []
      const highlights = { samples: 0, minimumOpacity: 1, geometryTransitions: 0, maximumTransitionMs: 0 }
      Object.assign(window, { observedAgentEditPhases: phases, observedAgentHighlights: highlights })
      new MutationObserver(() => {
        const transition = document.querySelector('[data-testid="external-edit-transition"]')
        if (transition) phases.push(transition.getAttribute('data-phase') ?? '')
        for (const box of document.querySelectorAll('[data-testid="external-edit-transition-box"]')) {
          highlights.samples++
          highlights.minimumOpacity = Math.min(highlights.minimumOpacity, Number(getComputedStyle(box).opacity))
          for (const animation of box.getAnimations()) {
            if (animation instanceof CSSTransition && ['width', 'height'].includes(animation.transitionProperty)) {
              highlights.geometryTransitions++
              highlights.maximumTransitionMs = Math.max(highlights.maximumTransitionMs,
                Number(animation.effect?.getTiming().duration ?? 0))
            }
          }
        }
      }).observe(document.body, { childList: true, attributes: true, subtree: true, characterData: true })
    })
    const intro = page.getByRole('complementary', { name: 'Quick start', exact: true })
    await intro.hover()
    const previewBounds = await page.getByTestId('document-preview').boundingBox()
    await page.getByLabel('Ask the Agent to work in this document…', { exact: true }).fill('Edit this document with visible feedback.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByTestId('external-edit-transition-box').first()).toBeVisible()
    const notices = await page.evaluate(() => {
      const intro = document.querySelector('[aria-label="Quick start"]')!.getBoundingClientRect()
      const progress = document.querySelector('.externalEditTransitionStatus')!.getBoundingClientRect()
      return { introBottom: intro.bottom, progressTop: progress.top }
    })
    // The status must clear the Quick start card; its entrance transform may
    // leave a fractional gap smaller than the nominal spacing token.
    expect(notices.progressTop).toBeGreaterThan(notices.introBottom)
    expect(await page.getByTestId('document-preview').boundingBox()).toEqual(previewBounds)
    await page.screenshot({ path: `../../.benchmarks/agent-edit-continuity-${width}.png` })
    const agent = page.getByRole('complementary', { name: 'Agent', exact: true })
    await expect(agent.getByText(
      'The workspace was updated and compiled successfully.',
      { exact: true }
    )).toHaveCount(1, { timeout: 60_000 })
    await expect(agent.getByRole('alert')).toHaveCount(0)
    await expect(page.getByTestId('external-edit-transition')).not.toBeVisible()
    await expect(page.locator('.externalEditTransitionStatus')).toHaveCount(0)
    await expect(page.getByTestId('external-edit-transition-box')).toHaveCount(0)
    const phases = await page.evaluate(() => (window as unknown as { observedAgentEditPhases: string[] }).observedAgentEditPhases)
    expect(phases.filter((phase) => phase === 'remove' || phase === 'add'), JSON.stringify({ phases: [...new Set(phases)], consoleErrors })).not.toEqual([])
    const highlights = await page.evaluate(() => (window as unknown as {
      observedAgentHighlights: { samples: number; minimumOpacity: number; geometryTransitions: number; maximumTransitionMs: number }
    }).observedAgentHighlights)
    expect(highlights.samples).toBeGreaterThan(0)
    expect(highlights.minimumOpacity).toBeGreaterThanOrEqual(.7)
    expect(highlights.geometryTransitions).toBeGreaterThan(0)
    expect(highlights.maximumTransitionMs).toBe(100)
    expect(consoleErrors.filter((error) => error.includes('External edit transition'))).toEqual([])
    await expect.poll(() => savedMain(page)).toBe('= Browser Agent\n\nEdited through the real workspace. 中文。\n')
  } finally { await api.close() }
})

test('cold font downloads retain animation planning without locking Agent edits', async ({ page }) => {
  const api = await startAgentApi()
  let delayedFonts = 0, planningTimedOut = false
  page.on('console', message => {
    if (message.text().includes('External edit transition query timed out')) planningTimedOut = true
  })
  try {
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    await page.route('**/NotoSansSC-Variable.ttf', async route => {
      delayedFonts++
      await new Promise(resolve => setTimeout(resolve, 2500))
      await route.continue()
    })
    await page.goto('./')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    const settings = await configureAgent(page, `${api.baseUrl}workspace/`)
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    await page.getByLabel('Ask the Agent to work in this document…', { exact: true }).fill('Edit while fonts are loading.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const edited = '= Browser Agent\n\nEdited through the real workspace. 中文。\n'
    await expect.poll(() => savedMain(page)).toBe(edited)
    const agent = page.getByRole('complementary', { name: 'Agent', exact: true })
    await expect(agent.getByText(
      'The workspace was updated and compiled successfully.',
      { exact: true }
    )).toHaveCount(1, { timeout: 60_000 })
    await expect(agent.getByRole('alert')).toHaveCount(0)
    expect(delayedFonts).toBeGreaterThan(0)
    expect(planningTimedOut).toBe(false)
    await expect(page.getByTestId('external-edit-transition')).toHaveCount(0)
    await expect(page.locator('.externalEditTransitionStatus')).toHaveCount(0)
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    await page.getByRole('button', { name: 'Hide Agent', exact: true }).click()
    const hasExport = async () => Object.keys((await savedWorkspace(page))?.resources ?? {})
      .some(path => path.endsWith('/exports/Agent.pdf'))
    await expect.poll(hasExport).toBe(true)
    // The exported PDF is a separate canonical transaction after the text edit.
    await webMenuAction(page, 'Edit', 'Undo')
    await expect.poll(hasExport).toBe(false)
    expect(await savedMain(page)).toBe(edited)
    await webMenuAction(page, 'Edit', 'Undo')
    await expect.poll(() => savedMain(page)).toBe('')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    // Restore a real document caret, rather than focusing the hidden input without one.
    await page.locator('.typstPage').first().click()
    await expect(page.getByTestId('document-input-bridge')).toHaveAttribute('data-input-enabled', 'true')
    await page.keyboard.insertText('Human editing still works.')
    await expect.poll(() => savedMain(page)).toBe('Human editing still works.')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  } finally { await api.close() }
})
