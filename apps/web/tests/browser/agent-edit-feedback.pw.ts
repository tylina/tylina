import { expect, test } from '@playwright/test'
import { startAgentApi } from './fixtures/agent-api'
import { configureAgent } from './fixtures/agent-product-ui'
import { savedMain, webMenuAction } from './helpers'
import { observeDocumentNavigation } from './fixtures/navigation-observer'

for (const slides of [false, true]) test(`Aurora Agent edit reveals its actual feedback in ${slides ? 'Slides' : 'Document'}`, async ({ page }, info) => {
  test.setTimeout(180_000)
  const observations = await observeDocumentNavigation(page, 700, ['sourceRangeToRenderedSelectionBoxes'], 400)
  const api = await startAgentApi((round) => {
    if (round === 0) return {
      tool: {
        name: 'edit',
        arguments: JSON.stringify({
          file_path: 'demo.typ',
          old_string: 'Thank You',
          new_string: 'See You'
        })
      }
    }
    if (round === 1) return {
      tool: {
        name: 'tylina',
        arguments: '{"command":"document.validate"}'
      }
    }
    return { text: 'The ending slide was updated.' }
  })
  try {
    await page.addInitScript(() => {
      localStorage.setItem('tylina.locale', 'en')
      localStorage.setItem('tylina.getting-started.acknowledged', 'true')
    })
    await page.goto('./')
    const root = page.getByTestId('tylina-root')
    await expect(root).toHaveAttribute('data-compile-status', 'success')
    await webMenuAction(page, 'Templates', 'Browse templates…')
    const gallery = page.getByRole('dialog', { name: 'Templates', exact: true })
    await gallery.getByPlaceholder('Search templates').fill('Aurora Borealis')
    await gallery.locator('.templateGalleryCard').filter({ has: page.locator('[data-template-card-favorite="tylina:slides/rich/aurora-borealis@4.0"]') }).locator('.templateGalleryCardMain').click()
    await gallery.getByRole('button', { name: 'Open as Draft', exact: true }).click()
    await expect(gallery).toBeHidden()
    await expect(root).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
    const settings = await configureAgent(page, api.baseUrl)
    await settings.locator('.appSettingsClose').click()
    if (slides) await page.locator('#web-toolbar').getByRole('button', { name: 'Slides', exact: true }).click()
    await webMenuAction(page, 'Tools', 'Agent')
    const preview = page.getByTestId('document-preview')
    await preview.evaluate((element) => {
      element.scrollTo({ top: 0 })
      const state = { visiblePages: [] as number[] }
      Object.assign(window, { editFeedbackProbe: state })
      const observer = new MutationObserver(() => {
        const viewport = element.getBoundingClientRect()
        for (const box of element.querySelectorAll('[data-testid="external-edit-transition-box"]')) {
          const rect = box.getBoundingClientRect(), index = Number(box.closest('[data-page-index]')?.getAttribute('data-page-index'))
          if (rect.height > 0 && rect.top >= viewport.top && rect.bottom <= viewport.bottom && !state.visiblePages.includes(index)) state.visiblePages.push(index)
        }
      })
      observer.observe(element, { subtree: true, attributes: true, childList: true })
      element.addEventListener('scroll', () => element.setAttribute('data-probe-scroll', String(element.scrollTop)))
    })
    await page.getByLabel('Ask the Agent to work in this document…', { exact: true }).fill('Change Thank You on the ending slide to See You.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const agent = page.getByRole('complementary', { name: 'Agent', exact: true })
    await expect(agent.getByText(
      'The ending slide was updated.',
      { exact: true }
    )).toHaveCount(1, { timeout: 60_000 })
    await expect(agent.getByRole('alert')).toHaveCount(0)
    await expect.poll(() => savedMain(page)).toContain('See You')
    await expect.poll(() => page.evaluate(() => (window as any).editFeedbackProbe.visiblePages.some((index: number) => index > 10)), { timeout: 20_000 }).toBe(true)
    await expect(page.getByTestId('external-edit-transition')).toHaveCount(0, { timeout: 15_000 })
    const lastPage = await page.evaluate(() => (window as any).editFeedbackProbe.visiblePages.at(-1))
    await expect(page.locator(`.typstPage[data-page-index="${lastPage}"]`)).toBeInViewport()
    if (!slides) expect(await preview.evaluate((element) => element.scrollTop)).toBeGreaterThan(1000)
    expect((await observations()).delayed).toBeGreaterThan(0)
    await page.screenshot({ path: info.outputPath('changed-slide.png') })
  } finally {
    await info.attach('provider-requests', { body: JSON.stringify(await observations()), contentType: 'application/json' })
    await api.close()
  }
})

test('Pi file edits link to exact History comparisons, including after reload', async ({ page }, info) => {
  test.setTimeout(120_000)
  const api = await startAgentApi((round) => {
    const calls = [
      { name: 'edit', arguments: JSON.stringify({ file_path: 'Review.typ', old_string: 'Original sentence.', new_string: 'First edit.' }) },
      { name: 'edit', arguments: JSON.stringify({ file_path: 'Review.typ', old_string: 'First edit.', new_string: 'Second edit.' }) },
      { name: 'tylina', arguments: '{"command":"document.validate"}' }
    ]
    return round < calls.length ? { tool: calls[round] } : { text: 'Both edits are complete.' }
  })
  api.setModels(['deepseek-v4-flash'])
  try {
    await page.route('https://api.deepseek.com/**', async (route) => {
      const response = await route.fetch({ url: new URL(`review${new URL(route.request().url()).pathname}`, api.baseUrl).href })
      await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': new URL(page.url()).origin } })
    })
    await page.addInitScript(() => { localStorage.setItem('tylina.locale', 'en'); localStorage.setItem('tylina.getting-started.acknowledged', 'true') })
    await page.goto('./')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    const chooser = page.waitForEvent('filechooser')
    await webMenuAction(page, 'File', 'Open…')
    await (await chooser).setFiles({ name: 'Review.typ', mimeType: 'text/plain', buffer: Buffer.from('Original sentence.') })
    await expect.poll(() => savedMain(page)).toBe('Original sentence.')
    const settings = await configureAgent(page, 'https://api.deepseek.com', { model: 'deepseek-v4-flash' })
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    const prompt = page.getByLabel('Ask the Agent to work in this document…', { exact: true })
    await prompt.fill('Make two successive edits to this sentence.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const agent = page.getByRole('complementary', { name: 'Agent', exact: true })
    await expect(agent.getByText(
      'Both edits are complete.',
      { exact: true }
    )).toHaveCount(1, { timeout: 60_000 })
    await expect(agent.getByRole('alert')).toHaveCount(0)
    await expect.poll(() => savedMain(page)).toBe('Second edit.')
    for (const reload of [false, true]) {
      if (reload) {
        await page.reload()
        await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
        if (!await prompt.isVisible()) await webMenuAction(page, 'Tools', 'Agent', false)
        await expect(agent.getByText(
          'Both edits are complete.',
          { exact: true }
        )).toHaveCount(1)
        await expect(agent.getByRole('alert')).toHaveCount(0)
      }
      const activity = page.locator('details.workspaceAgentActivity').first()
      await expect(activity).toHaveCount(1)
      await expect(activity.getByRole('button', {
        name: 'Review changes',
        exact: true
      })).toHaveCount(0)
      const transcript = agent.locator('.workspaceAgentTranscriptItems')
      const edits = transcript.locator(
        ':scope > .workspaceAgentToolCall[data-impact="mutation"]'
      )
      await expect(edits).toHaveCount(2)
      const reviews = edits.getByRole('button', {
        name: 'Review changes', exact: true
      })
      await expect(reviews).toHaveCount(2)
      await reviews.first().click()
      const history = page.getByRole('dialog', { name: 'Version History', exact: true })
      await expect(history).toBeVisible()
      await history.getByRole('tab', { name: /Source/ }).click()
      await expect(history.locator('.sourceDiffViewer')).toContainText('Original sentence.')
      await expect(history.locator('.sourceDiffViewer')).toContainText('First edit.')
      await expect(history.locator('.sourceDiffViewer')).not.toContainText('Second edit.')
      await page.screenshot({ path: info.outputPath(`review-${reload ? 'restored' : 'live'}.png`) })
      await page.keyboard.press('Escape')
      expect(await savedMain(page)).toBe('Second edit.')
    }
  } finally { await api.close() }
})


for (const typing of [false, true]) test(`Cherry card ${typing ? 'typing animation' : 'visual History'} preserves nested content`, async ({ page }, info) => {
  test.setTimeout(120_000)
  const api = await startAgentApi((round) => {
    if (round === 0) return {
      tool: {
        name: 'edit',
        arguments: JSON.stringify({
          file_path: 'demo.typ',
          old_string: typing
            ? 'brief bloom of cherry blossoms.'
            : 'under blooming sakura trees',
          new_string: typing
            ? 'brief bloom of cherry blossoms, and the impermanence it honours.'
            : 'beneath the blooming trees'
        })
      }
    }
    if (round === 1) return {
      tool: {
        name: 'tylina',
        arguments: '{"command":"document.validate"}'
      }
    }
    return { text: 'The card wording was updated.' }
  })
  try {
    await page.addInitScript(() => {
      localStorage.setItem('tylina.locale', 'en')
      localStorage.setItem('tylina.getting-started.acknowledged', 'true')
    })
    await page.goto('./')
    const root = page.getByTestId('tylina-root')
    await expect(root).toHaveAttribute('data-compile-status', 'success')
    await webMenuAction(page, 'Templates', 'Browse templates…')
    const gallery = page.getByRole('dialog', { name: 'Templates', exact: true })
    await gallery.getByPlaceholder('Search templates').fill('Cherry')
    await gallery.locator('.templateGalleryCardMain').first().click()
    await gallery.getByRole('button', { name: 'Open as Draft', exact: true }).click()
    await expect(gallery).toBeHidden()
    await expect(root).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
    const settings = await configureAgent(page, api.baseUrl)
    await settings.locator('.appSettingsClose').click()
    await webMenuAction(page, 'Tools', 'Agent')
    if (typing) await page.evaluate(() => {
      const frames: string[] = []
      Object.assign(window, { cardTypingFrames: frames })
      new MutationObserver(() => {
        const boxes = [...document.querySelectorAll('[data-testid="external-edit-transition-box"][data-motion="extend"]')]
        const shape = boxes.map((box) => `${box.closest('[data-page-index]')?.getAttribute('data-page-index')}:${box.getAttribute('style')}`).join('|')
        if (shape && !frames.includes(shape) && frames.length < 100) frames.push(shape)
      }).observe(document.body, { subtree: true, attributes: true, childList: true })
    })
    await page.getByLabel('Ask the Agent to work in this document…', { exact: true }).fill('Reword the card paragraph.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const agent = page.getByRole('complementary', { name: 'Agent', exact: true })
    await expect(agent.getByText(
      'The card wording was updated.',
      { exact: true }
    )).toHaveCount(1, { timeout: 60_000 })
    await expect(agent.getByRole('alert')).toHaveCount(0)
    await expect.poll(() => savedMain(page)).toContain(typing ? 'the impermanence it honours.' : 'beneath the blooming trees')
    if (typing) {
      await expect.poll(() => page.evaluate(() => (window as any).cardTypingFrames.length)).toBeGreaterThan(2)
      expect(await page.evaluate(() => (window as any).cardTypingFrames.every((frame: string) => frame.split('|').every((box) => box.startsWith('3:'))))).toBe(true)
      await expect(page.getByTestId('external-edit-transition')).toHaveCount(0, { timeout: 15_000 })
      await page.screenshot({ path: info.outputPath('cherry-card-after-typing.png') })
      return
    }
    const activity = page.locator('details.workspaceAgentActivity').first()
    if (await activity.count()) {
      await expect(activity.getByRole('button', {
        name: 'Review changes', exact: true
      })).toHaveCount(0)
    }
    const externalEdit = agent.locator(
      '.workspaceAgentTranscriptItems > ' +
      '.workspaceAgentToolCall[data-impact="mutation"]'
    )
    await expect(externalEdit).toHaveCount(1)
    await externalEdit.getByRole('button', {
      name: 'Review changes', exact: true
    }).click()
    const diff = page.getByTestId('history-visual-diff')
    await expect(diff).toBeVisible({ timeout: 60_000 })
    await expect(diff.locator('.workspaceHistoryVisualChangeBox')).toHaveCount(4)
    await expect(diff.locator('.workspaceHistoryVisualPage')).toHaveCount(2)
    await page.screenshot({ path: info.outputPath('cherry-card-visual-diff.png') })
  } finally { await api.close() }
})

for (const slides of [false, true]) test(`independent paragraph edits animate across pages in ${slides ? 'Slides' : 'Document'}`, async ({ page }, info) => {
  test.setTimeout(120_000)
  await observeDocumentNavigation(page, 250, ['sourceRangeToRenderedSelectionBoxes'])
  const before = '#set page(width: 400pt, height: 260pt, margin: 20pt)\n#let wrap(body) = block(body)\n' +
    '#wrap[#wrap[First _paragraph_ has its old ending.]]\n#pagebreak()\n' +
    '#wrap[Second _paragraph_ has another old ending.]'
  const after = before.replace('its old ending', 'a longer, carefully revised ending')
    .replace('another old ending', 'its own independently revised ending')
  const api = await startAgentApi((round) => {
    if (round === 0) return {
      tool: {
        name: 'edit',
        arguments: JSON.stringify({
          file_path: 'Paragraphs.typ',
          old_string: before,
          new_string: after
        })
      }
    }
    if (round === 1) return {
      tool: {
        name: 'tylina',
        arguments: '{"command":"document.validate"}'
      }
    }
    return { text: 'Both paragraphs were revised.' }
  })
  try {
    await page.addInitScript(() => {
      localStorage.setItem('tylina.locale', 'en')
      localStorage.setItem('tylina.getting-started.acknowledged', 'true')
    })
    await page.goto('./')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    const chooser = page.waitForEvent('filechooser')
    await webMenuAction(page, 'File', 'Open…')
    await (await chooser).setFiles({ name: 'Paragraphs.typ', mimeType: 'text/plain', buffer: Buffer.from(before) })
    await expect.poll(() => savedMain(page)).toBe(before)
    const settings = await configureAgent(page, api.baseUrl)
    await settings.locator('.appSettingsClose').click()
    if (slides) await page.locator('#web-toolbar').getByRole('button', { name: 'Slides', exact: true }).click()
    await webMenuAction(page, 'Tools', 'Agent')
    await page.evaluate(() => {
      const frames: Record<string, string[]> = {}
      Object.assign(window, { paragraphFrames: frames })
      new MutationObserver(() => {
        for (const box of document.querySelectorAll('[data-testid="external-edit-transition-box"][data-motion="extend"]')) {
          const page = box.closest('[data-page-index]')?.getAttribute('data-page-index')
          if (page === undefined || page === null) continue
          const value = box.getAttribute('style') ?? '', values = frames[page] ??= []
          if (!values.includes(value) && values.length < 100) values.push(value)
        }
      }).observe(document.body, { subtree: true, attributes: true, childList: true })
    })
    await page.getByLabel('Ask the Agent to work in this document…', { exact: true }).fill('Revise both paragraphs together.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const agent = page.getByRole('complementary', { name: 'Agent', exact: true })
    await expect(agent.getByText(
      'Both paragraphs were revised.',
      { exact: true }
    )).toHaveCount(1, { timeout: 60_000 })
    await expect(agent.getByRole('alert')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => Math.min(...['0', '1'].map((index) => (window as any).paragraphFrames[index]?.length ?? 0))),
      { timeout: 15_000 }).toBeGreaterThan(1)
    await expect(page.getByTestId('external-edit-transition')).toHaveCount(0, { timeout: 15_000 })
    expect(await savedMain(page)).toBe(after)
    await expect(page.getByTestId('document-preview').locator('.typstPage[data-page-index="1"]')).toBeInViewport()
    if (slides) await expect.poll(() => page.locator('.slidesSidebarThumbnail').evaluateAll((thumbnails) => {
      const generations = thumbnails.map((thumbnail) => thumbnail.getAttribute('data-thumbnail-render-generation'))
      return generations.length === 2 && generations.every(Boolean) && new Set(generations).size === 1
    })).toBe(true)
    await page.screenshot({ path: info.outputPath('multi-paragraph-typing.png') })
  } finally { await api.close() }
})
