import { expect, test } from '@playwright/test'
import { append } from './fixtures/git-ui'
import { savedMain, webMenuAction } from './helpers'

for (const load of ['dependencies', 'all']) test(`a real anonymous GitLab project (${load}) preserves imports, edits and the matching Git history`, async ({ page }) => {
  test.skip(process.env.TYLINA_REAL_GITLAB_SMOKE !== '1' && !test.info().config.metadata.publicDeployment, 'Explicit public GitLab acceptance')
  test.setTimeout(180_000)
  const url = new URL('./', test.info().project.use.baseURL!)
  url.searchParams.set('repo', 'https://gitlab.com/nathan-ed/typst-package-taskize')
  url.searchParams.set('load', load)
  url.searchParams.set('provider', 'gitlab'); url.searchParams.set('ref', '631b28f7ad573b177e419dc6749484cb8cad5fd8'); url.searchParams.set('main', 'tests/test-simple.typ')
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto(url.href)
  await expect.poll(() => savedMain(page), { timeout: 120_000 }).toContain('#import "../../../desktop/tests/lib.typ": tasks')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 60_000 })
  await append(page, '\nEdited in Tylina from GitLab.')
  await page.reload()
  await expect.poll(() => savedMain(page)).toContain('Edited in Tylina from GitLab.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await expect(page.locator('.typst-doc')).toBeVisible()
  await page.screenshot({ path: `../../.benchmarks/web-real-gitlab-${load}.png` })
  const unchanged = await savedMain(page)
  await webMenuAction(page, 'File', 'Git')
  await page.getByRole('region', { name: 'Git', exact: true }).getByRole('button', { name: 'View commit history', exact: true }).click()
  const history = page.getByRole('dialog', { name: 'Version History', exact: true })
  if (load === 'dependencies') {
    // A lazy working copy starts its own local Git history; it has no remote commit graph.
    await expect(history.getByText('No commits yet. Create your first commit in Git.', { exact: true })).toBeVisible()
    await expect(history.locator('.gitCommitSubject')).toHaveCount(0)
    expect(await savedMain(page)).toBe(unchanged)
    return
  }
  await expect(history.locator('.gitCommitSubject h3')).toHaveText(/\S+/, { timeout: 60_000 })
  await expect(history.locator('.gitDiffBody')).toBeVisible({ timeout: 60_000 })
  await expect(history.locator('.gitHistoryDetail .gitError')).toHaveCount(0)
  expect(await savedMain(page)).toBe(unchanged)
  await page.screenshot({ path: `../../.benchmarks/web-real-gitlab-history-${load}.png` })
})
