import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const site = resolve(process.env.TYLINA_WEBSITE_ROOT ?? fileURLToPath(new URL('../../../../local/tylina.github.io', import.meta.url)))
const run = promisify(execFile)
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf' }

for (const index of [0, 1]) test(`an open editor from retained release ${index + 1} loads new features and saves after the site is upgraded`, async ({ page }) => {
  const previous = JSON.parse(await readFile(join(site, 'web-app.previous.json'), 'utf8'))[index]
  expect(previous, 'Build the combined website with two pinned prior releases first').toBeDefined()
  const archive = join(site, '.web-artifacts', `${previous.tag}.tar.gz`)
  const bytes = await readFile(archive)
  expect(bytes.length).toBe(previous.archive.bytes)
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(previous.archive.sha256)
  const temporary = await mkdtemp(join(tmpdir(), 'tylina-web-upgrade-'))
  const oldApp = join(temporary, 'app')
  let root = temporary, upgraded = false
  const oldRequests: string[] = [], after: { path: string; status: number }[] = []
  const server = createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://localhost')
    if (url.pathname === '/host') {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      response.end('<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div></body></html>')
      return
    }
    const path = resolve(root, `.${decodeURIComponent(url.pathname)}`)
    if (relative(root, path).split(sep).includes('..')) { response.writeHead(403); response.end(); return }
    const record = { path: url.pathname, status: 200 }
    if (upgraded) after.push(record)
    else oldRequests.push(record.path)
    try {
      const info = await stat(path), file = info.isDirectory() ? join(path, 'index.html') : path
      await stat(file)
      response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' })
      await pipeline(createReadStream(file), response)
    } catch {
      record.status = 404
      if (!response.headersSent) response.writeHead(404)
      response.end()
    }
  })
  try {
    await mkdir(oldApp)
    await run('tar', ['-xzf', archive, '-C', oldApp, '--no-same-owner'])
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No upgrade test server address')
    await page.goto(`http://127.0.0.1:${address.port}/host`)
    const source = '= An open document\n\nEditing survives a deployment. 中文。'
    await page.evaluate(async (source) => {
      const url = '/app/tylina-embed.js'
      const { createTylinaEditor } = await import(/* @vite-ignore */ url)
      const editor = await createTylinaEditor(document.getElementById('editor'), {
        editorUrl: '/app/embed.html', locale: 'en', theme: 'light',
        workspace: { name: 'Upgrade acceptance', mainFile: 'main.typ', files: { 'main.typ': source } },
        async onSave(workspace: { files: Record<string, string> }) { sessionStorage.setItem('host-files', JSON.stringify(workspace.files)) }
      })
      Object.assign(window, { editor }); await editor.setMode('split')
    }, source)
    const editor = page.frameLocator('#editor iframe')
    await expect(editor.locator('.typst-doc')).toBeVisible({ timeout: 90_000 })
    const main = editor.getByTestId('monaco-source-editor')
    await main.click({ position: { x: 100, y: 12 } })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    await page.keyboard.insertText('\n\nBefore the upgrade.')
    const saved = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('host-files') ?? '{}'))
    await expect.poll(async () => (await saved())['main.typ']).toBe(`${source}\n\nBefore the upgrade.`)
    expect(oldRequests.some((path) => path.includes('/javascript-'))).toBe(false)
    const navigations: string[] = []
    page.on('framenavigated', (frame) => navigations.push(frame.url()))
    root = join(site, 'dist'); upgraded = true
    if (!await editor.getByTestId('workspace-sidebar').isVisible()) {
      await editor.getByRole('button', { name: 'Sidebar', exact: true }).click()
    }
    await editor.locator('[data-workspace-action="new-file"]').click()
    await editor.locator('[data-workspace-tree-inline-editor] input').fill('notes.js')
    await page.keyboard.press('Enter')
    await editor.locator('.workspaceFileButton').filter({ hasText: 'notes.js' }).click()
    await main.click({ position: { x: 80, y: 12 } })
    await page.keyboard.insertText('const survived = true;')
    await expect.poll(async () => (await saved())['notes.js']).toBe('const survived = true;')
    const lazy = after.filter((request) => request.path.includes('/javascript-'))
    expect(lazy).toHaveLength(1)
    expect(lazy[0].status).toBe(200)
    const retained = JSON.parse(await readFile(join(site, 'dist/app/retained-assets.json'), 'utf8'))
    expect(retained.retained[index].files).toContain(lazy[0].path.slice('/app/'.length))
    await editor.getByRole('button', { name: 'File', exact: true }).click()
    await editor.getByRole('menuitem', { name: 'Export Tool…', exact: true }).click()
    const dialog = editor.getByRole('dialog', { name: 'Export', exact: true })
    await expect(dialog.locator('[data-export-preview-page]')).toHaveCount(1)
    const pending = page.waitForEvent('download')
    await dialog.getByRole('button', { name: 'Download', exact: true }).click()
    expect((await readFile((await (await pending).path())!)).subarray(0, 5).toString()).toBe('%PDF-')
    await page.keyboard.press('Escape')
    expect((await saved())['main.typ']).toBe(`${source}\n\nBefore the upgrade.`)
    expect(navigations).toEqual([])
    expect(after.filter((request) => request.status !== 200)).toEqual([])
    await page.screenshot({ path: `../../.benchmarks/web-upgrade-${index + 1}.png` })
  } finally {
    await page.close()
    server.closeAllConnections()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(temporary, { recursive: true, force: true })
  }
})
