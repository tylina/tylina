import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { savedMain, savedWorkspace, webMenuAction } from './helpers'

test('a dependency-only subdirectory compiles dynamic imports, persists bytes and never enables remote push', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
  const commit = 'a'.repeat(40), tree = 'b'.repeat(40), subtree = 'c'.repeat(40)
  const files: Record<string, string> = {
    'main.typ': '#let part = "body"\n#include (part + ".typ")',
    'body.typ': 'Downloaded document dependency.',
    'next.typ': 'Dependency added by a later edit.',
    'unused.typ': 'This file must not download.'
  }
  const downloads: string[] = []
  await page.route('https://api.github.com/repos/testing/lazy/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.includes('/commits/')) await route.fulfill({ json: { sha: commit, commit: { tree: { sha: tree } } } })
    else if (path.endsWith(tree)) await route.fulfill({ json: { tree: [{ path: 'paper', type: 'tree', sha: subtree }] } })
    else if (path.endsWith(subtree)) await route.fulfill({ json: { truncated: false, tree: Object.entries(files).map(([path, bytes]) => ({ path, type: 'blob', mode: '100644', size: Buffer.byteLength(bytes), sha: createHash('sha1').update(`blob ${Buffer.byteLength(bytes)}\0${bytes}`).digest('hex') })) } })
    else await route.fulfill({ status: 404 })
  })
  await page.route('https://raw.githubusercontent.com/testing/lazy/**', async (route) => {
    const path = new URL(route.request().url()).pathname.split('/').at(-1)!
    downloads.push(path)
    await route.fulfill({ body: files[path], contentType: 'application/octet-stream' })
  })
  await page.goto('./')
  await webMenuAction(page, 'File', 'Open from GitHub / GitLab…')
  await expect(page.getByLabel('Only load files needed by the main document')).toBeChecked()
  await page.getByLabel('Repository or workspace URL').fill('https://github.com/testing/lazy')
  await page.getByText('Subdirectory, branch and main file', { exact: true }).click()
  await page.getByLabel('Workspace subdirectory (optional)').fill('paper')
  await page.getByLabel('Branch, tag or commit (optional)').fill('main')
  await page.getByRole('button', { name: 'Open workspace', exact: true }).click()
  const root = page.getByTestId('tylina-root')
  await expect(root).toHaveAttribute('data-compile-status', 'success', { timeout: 90_000 })
  await expect.poll(() => savedMain(page)).toBe(files['main.typ'])
  expect(new URL(page.url()).searchParams.get('dir')).toBe('paper')
  expect(new URL(page.url()).searchParams.get('main')).toBe('main.typ')
  expect(downloads).toEqual(['main.typ', 'body.typ'])
  await page.getByRole('button', { name: 'Split', exact: true }).click()
  await page.getByTestId('monaco-source-editor').click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.insertText('\n#include "next.typ"')
  await expect.poll(() => savedMain(page)).toContain('#include "next.typ"')
  await expect.poll(async () => Object.keys((await savedWorkspace(page))?.files ?? {}).some((path) => path.endsWith('/next.typ'))).toBe(true)
  await expect(root).toHaveAttribute('data-compile-status', 'success')
  expect(downloads).toEqual(['main.typ', 'body.typ', 'next.typ'])
  await page.reload()
  await expect(root).toHaveAttribute('data-compile-status', 'success', { timeout: 90_000 })
  expect(downloads).toEqual(['main.typ', 'body.typ', 'next.typ'])
  await webMenuAction(page, 'File', 'Git')
  await expect(page.locator('.gitPanel')).not.toContainText('testing/lazy')
  await page.screenshot({ path: '../../.benchmarks/web-lazy-subdirectory.png' })
})
