import { expect, test } from '@playwright/test'
import { zipSync, strToU8 } from 'fflate'
import { webMenuAction } from './helpers'
import { append, commit, group, openGit, panel } from './fixtures/git-ui'

const source = `#set page(paper: "a5", margin: 18mm)
#set text(size: 11pt)
#set par(justify: true)
#set heading(numbering: "1.")

= A quieter place to write <introduction>

A good writing environment makes room for the document. Tools remain within reach,
while the page keeps its place at the centre of the work.

== A deliberate revision

An early draft is a place to explore. Later revisions clarify the argument, connect
the evidence, and leave enough context for another reader to follow the decisions.

- Keep the source and its resources together.
- Review a change before deciding to publish it.
- Preserve the version that came before.

== Notes for the next draft

The next revision will bring the observations together and give each section a
clearer purpose. The original notes remain available for comparison.
`

test('version controls share the sidebar layout and remain readable with a real document and many files', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  await page.goto('/')
  const files: Record<string, Uint8Array> = { 'main.typ': strToU8(source) }
  for (const name of ['introduction', 'background', 'research-methods', 'observations', 'discussion', 'conclusions', 'acknowledgments']) {
    files[`chapters/${name}.typ`] = strToU8(`= ${name}\n\nNotes for the manuscript.\n`)
  }
  files['appendices/extended-notes-on-research-methodology.typ'] = strToU8('= Supplementary notes\n')
  files['figures/measurements.csv'] = strToU8('sample,value\nfirst,12\nsecond,18\n')
  files['references.bib'] = strToU8('@book{writing, title={Writing and revision}, author={A. Writer}, year={2024}}')
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await chooser).setFiles({ name: 'Writing study.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) })
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
  await openGit(page)
  await panel(page).getByRole('button', { name: 'Initialize Git', exact: true }).click()
  await expect(group(page, 'unstaged').locator('li')).toHaveCount(11)
  await expect(group(page, 'staged')).toBeHidden()
  await group(page, 'unstaged').getByRole('button', { name: 'Stage main.typ', exact: true }).click()
  await expect(group(page, 'staged').locator('li')).toHaveCount(1)
  const message = panel(page).getByLabel('Commit message', { exact: true })
  expect((await message.boundingBox())!.height).toBeLessThanOrEqual(32)
  expect(await message.evaluate((node) => getComputedStyle(node).resize)).toBe('none')
  await message.fill('A longer explanation.\n'.repeat(20))
  await expect.poll(async () => (await message.boundingBox())!.height).toBe(144)
  expect(await message.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true)
  await message.fill('Outline the writing study\n\nDescribe the decision behind this revision.')
  await expect.poll(async () => (await message.boundingBox())!.height).toBeGreaterThan(60)
  await message.fill('Outline the writing study')
  await expect.poll(async () => (await message.boundingBox())!.height).toBeLessThanOrEqual(32)
  const header = panel(page).locator(':scope > header')
  await expect(header.getByRole('button', { name: 'View commit history' })).toBeVisible()
  await expect(header.getByRole('button', { name: 'Refresh changes' })).toBeVisible()
  await group(page, 'unstaged').getByRole('button', { name: 'Added chapters/background.typ', exact: true }).hover()
  await page.screenshot({ path: '../../.benchmarks/web-versioning-sidebar-light.png' })
  await panel(page).screenshot({ path: '../../.benchmarks/web-versioning-sidebar-detail.png' })

  const staged = group(page, 'staged').getByRole('button', { name: 'Added main.typ', exact: true })
  await staged.click()
  const comparison = page.getByRole('dialog', { name: 'Compare changes', exact: true })
  await expect(comparison.locator('.workspaceHistoryDiff')).toContainText('A quieter place to write')
  expect(await comparison.locator('.workspaceHistoryDiff').evaluate((node) => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(12)
  await page.screenshot({ path: '../../.benchmarks/web-versioning-staged-diff.png' })
  await page.keyboard.press('Escape')
  await expect(staged).toBeFocused()
  await commit(page, 'Outline the writing study\n\nEstablish the argument and retain the original research notes.')
  await append(page, '\nThe review now includes a concrete plan for the next round of edits.\n')
  await expect(group(page, 'unstaged').getByRole('button', { name: 'Modified main.typ', exact: true })).toBeVisible()
  await group(page, 'unstaged').getByRole('button', { name: 'Stage main.typ', exact: true }).click()
  await expect(group(page, 'staged').locator('li')).toHaveCount(1)
  await commit(page, 'Clarify the revision plan\n\nAdd a concrete next step without changing the original argument.')
  await expect(group(page, 'staged')).toBeHidden()
  await expect.poll(async () => (await message.boundingBox())!.height).toBeLessThanOrEqual(32)
  await panel(page).getByRole('button', { name: 'View commit history', exact: true }).click()
  const history = page.getByRole('dialog', { name: 'Version History', exact: true })
  await expect(history.locator('.gitCommitDetailHeader')).toContainText('Clarify the revision plan')
  await history.getByRole('button', { name: 'Show full file', exact: true }).click()
  await expect(history.locator('.workspaceHistoryDiff')).toContainText('A quieter place to write')
  await page.screenshot({ path: '../../.benchmarks/web-versioning-commit-light.png' })
  await history.getByRole('button', { name: 'View parent commit', exact: true }).click()
  await expect(history.locator('.gitCommitSubject h3')).toHaveText('Outline the writing study')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(history.locator('.gitHistoryList [aria-current="true"]')).toBeInViewport({ ratio: 0.99 })
  await expect.poll(() => history.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  await expect(history.locator('.workspaceHistoryDiff')).toContainText('A quieter place to write')
  await page.screenshot({ path: '../../.benchmarks/web-versioning-commit-dark-narrow.png' })
  await page.keyboard.press('Escape')
  await expect(panel(page).getByRole('button', { name: 'View commit history', exact: true })).toBeFocused()
  await page.screenshot({ path: '../../.benchmarks/web-versioning-sidebar-dark-narrow.png' })
})
