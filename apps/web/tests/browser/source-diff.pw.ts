import { expect, test } from '@playwright/test'
import { savedMain } from './helpers'
import { gitRemote } from './fixtures/git-remote'
import { gitState, openGit, panel } from './fixtures/git-ui'

test('remote review shows distinct hunks and paginates full source without changing the working copy', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  const remote = await gitRemote(page)
  const original = Array.from({ length: 1200 }, (_, i) => `Research note ${i + 1}.`).join('\n') + '\n'
  remote.update({ 'notes.txt': original })
  try {
    await page.goto('/?repo=https%3A%2F%2Fgithub.com%2Ftesting%2Fwriting&ref=main&main=main.typ')
    await expect.poll(() => savedMain(page)).toBe('Remote writing.')
    const head = (await gitState(page)).state.head.commit
    await openGit(page)
    remote.update({ 'notes.txt': original.replace('Research note 3.', 'A revised opening.').replace('Research note 1195.', 'A revised conclusion.') })
    await panel(page).getByRole('button', { name: 'Pull…', exact: true }).click()
    const review = page.getByRole('dialog', { name: 'Review remote changes', exact: true })
    const diff = review.locator('.workspaceHistoryDiff')
    await expect(diff.locator('[data-kind="removed"] code')).toHaveText(['Research note 3.', 'Research note 1195.'])
    await expect(diff.locator('[data-kind="added"] code')).toHaveText(['A revised opening.', 'A revised conclusion.'])
    await expect(diff).toContainText('unchanged lines collapsed')
    await page.screenshot({ path: '../../.benchmarks/web-source-diff-hunks.png' })
    await review.getByRole('button', { name: 'Show full file', exact: true }).click()
    await expect(diff.locator(':scope > div')).toHaveCount(400)
    const next = review.getByRole('button', { name: 'Next difference page', exact: true })
    await expect(next).toBeInViewport()
    await next.click()
    await expect(review.getByRole('combobox', { name: 'Difference page', exact: true })).toHaveValue('1')
    await expect(diff).toContainText('Research note 700.')
    await expect(diff).not.toContainText('Research note 3.')
    await next.click(); await next.click()
    await expect(next).toBeDisabled()
    await expect(diff).toContainText('Research note 1200.')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: 'dark' })
    const previous = review.getByRole('button', { name: 'Previous difference page', exact: true })
    await expect(previous).toBeInViewport(); await previous.click()
    await expect(diff).toContainText('A revised conclusion.')
    expect((await previous.boundingBox())!.width).toBeLessThanOrEqual(32)
    await expect(review.getByRole('combobox', { name: 'Difference page', exact: true })).toBeInViewport()
    await page.screenshot({ path: '../../.benchmarks/web-source-diff-paging-narrow.png' })
    await review.getByRole('combobox', { name: 'Difference page', exact: true }).selectOption('0')
    await expect(diff).toContainText('A revised opening.')
    await review.getByRole('button', { name: 'Show changed lines', exact: true }).click()
    await expect(diff).toContainText('A revised opening.')
    await expect(review.getByRole('navigation', { name: 'Difference pages' })).toBeHidden()
    await page.keyboard.press('Escape')
    expect((await gitState(page)).state.head.commit).toBe(head)
    expect(await savedMain(page)).toBe('Remote writing.')
  } finally { remote.dispose() }
})
