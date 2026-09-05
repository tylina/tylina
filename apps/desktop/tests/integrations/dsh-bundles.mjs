import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/web/package.json'))
const { chromium, expect } = require('@playwright/test')
const run = promisify(execFile)
const version = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version
const modes = process.argv.slice(2).length ? process.argv.slice(2) : ['wasm', 'native']
await mkdir(join(root, '.benchmarks'), { recursive: true })

for (const mode of modes) {
  assert.ok(['wasm', 'native'].includes(mode))
  const home = await mkdtemp(join(root, `.benchmarks/dsh-${mode}-`))
  const env = { ...process.env, DSH_HOME: home }
  const archive = join(root, `release/dsh/tylina-dsh-${mode}-${version}.tgz`)
  await access(archive)
  await run('dsh', ['plugin', '--profile', 'tylina', 'add', archive, '--offline'], { env, maxBuffer: 2 ** 20 })
  const profile = join(home, 'profiles/tylina/package.json')
  const manifest = JSON.parse(await readFile(profile, 'utf8'))
  manifest.dsh.profile.bundles = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', `@tylina/dsh-${mode}`]
  await writeFile(profile, JSON.stringify(manifest, null, 2) + '\n')
  if (mode === 'native' && process.platform !== 'win32') {
    for (const name of ['tinymist', 'tylina-tinymist']) {
      await access(join(home, `profiles/tylina/node_modules/@tylina/dsh-native/runtime/${name}`), constants.X_OK)
    }
  }
  const server = spawn('dsh', ['--profile', 'tylina', '--host', '127.0.0.1', '--port', '0', '--no-open'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  let resolveUrl, rejectUrl
  const urlReady = new Promise((resolve, reject) => { resolveUrl = resolve; rejectUrl = reject })
  const timer = setTimeout(() => rejectUrl(new Error('dsh startup timed out')), 30_000)
  server.stdout.on('data', (chunk) => {
    output += chunk
    const match = output.match(/dsh web: (http:\/\/\S+)/u)
    if (match) { clearTimeout(timer); resolveUrl(match[1]) }
  })
  server.stderr.on('data', (chunk) => { output += chunk })
  server.on('exit', () => { clearTimeout(timer); rejectUrl(new Error('dsh exited before startup')) })
  let browser
  let page
  try {
    const url = await urlReady
    const origin = new URL(url).origin
    assert.equal((await fetch(`${origin}/tylina/`)).status, 401, 'the app must require the Harness session')
    browser = await chromium.launch({ headless: Boolean(process.env.CI) })
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    await context.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    page = await context.newPage()
    const errors = []
    const sockets = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('websocket', (socket) => { if (socket.url().includes('/tylina/runtime')) sockets.push(socket) })
    await page.goto(url)
    const continueButton = page.getByRole('button', { name: /^(继续|Continue)$/u })
    await continueButton.click()
    await page.getByRole('button', { name: /^(稍后配置|Set up later|Configure later)$/u }).click()
    await page.getByRole('button', { name: /^(打开 Tylina|Open Tylina)$/u }).click()
    const iframe = page.locator('.tylina-dsh-dialog iframe')
    const frame = await iframe.contentFrame()
    const menu = async (group, item) => {
      await frame.getByRole('button', { name: group, exact: true }).click()
      await frame.getByRole('menuitem', { name: item, exact: true }).click()
    }
    const chooser = page.waitForEvent('filechooser')
    await menu('File', 'Open…')
    const source = '#let title="Tylina in dsh"\r\n= #title\r\n\r\nHello 世界'
    await (await chooser).setFiles({ name: 'Plugin.typ', mimeType: 'text/plain', buffer: Buffer.from(source) })
    await expect(frame.locator('.typst-doc')).toBeVisible({ timeout: 30_000 })
    const readMain = async () => page.frames().find((item) => new URL(item.url(), origin).pathname === '/tylina/')?.evaluate(async () => {
      const request = indexedDB.open('tylina-dsh-workspaces')
      const db = await new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
      const get = (store, key) => new Promise((resolve, reject) => {
        const value = db.transaction(store).objectStore(store).get(key)
        value.onsuccess = () => resolve(value.result); value.onerror = () => reject(value.error)
      })
      try {
        const session = await get('session', 'current')
        const record = await get('workspaces', session.currentWorkspace.workspaceRootPath)
        return record.workspace.files[record.workspace.mainFilePath].contents
      } finally { db.close() }
    })
    await expect.poll(readMain).toBe(source)
    await menu('Format', 'Format Document')
    await expect.poll(readMain).toContain('#let title = "Tylina in dsh"')
    const formatted = await readMain()
    assert.ok(formatted.includes('\r\n'))
    await menu('Edit', 'Undo'); await expect.poll(readMain).toBe(source)
    await menu('Edit', 'Redo'); await expect.poll(readMain).toBe(formatted)
    await frame.getByRole('button', { name: 'Split', exact: true }).click()
    await frame.getByTestId('monaco-source-editor').click({ position: { x: 180, y: 12 } })
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    const edited = formatted + ' updated'
    await page.keyboard.insertText(' updated')
    await expect.poll(readMain).toBe(edited)
    await page.getByRole('button', { name: /^(关闭编辑器|Close editor)$/u }).click()
    await expect(iframe).toBeHidden()
    await page.getByRole('button', { name: /^(打开 Tylina|Open Tylina)$/u }).click()
    await expect.poll(readMain).toBe(edited)
    assert.equal(sockets.length, mode === 'native' ? 1 : 0, 'hiding the editor must retain its runtime')
    await expect(frame.locator('.typst-doc')).toBeVisible()
    await page.screenshot({ path: join(root, `.benchmarks/dsh-${mode}.png`) })
    await page.reload()
    await page.getByRole('button', { name: /^(稍后配置|Set up later|Configure later)$/u }).click()
    if (mode === 'native' && process.platform !== 'win32') {
      await expect.poll(async () => {
        const { stdout } = await run('ps', ['-axo', 'ppid=,comm='])
        return stdout.split('\n').filter((line) => {
          const [parent, ...command] = line.trim().split(/\s+/u)
          return parent === String(server.pid) && command.join(' ').includes('/runtime/')
        }).length
      }).toBe(0)
    }
    await page.getByRole('button', { name: /^(打开 Tylina|Open Tylina)$/u }).click()
    await expect.poll(readMain).toBe(edited)
    await expect(frame.locator('.typst-doc')).toBeVisible()
    assert.deepEqual(errors, [])
    console.log(`PASS ${mode}: packed install, authenticated Harness UI, real compile/format, edits, undo/redo, hide/reopen, reload and disposal`)
  } catch (error) {
    await page?.screenshot({ path: join(root, `.benchmarks/dsh-${mode}-failure.png`) }).catch(() => undefined)
    throw error
  } finally {
    clearTimeout(timer)
    await browser?.close()
    server.kill('SIGINT')
    const killed = setTimeout(() => server.kill('SIGKILL'), 5000)
    if (server.exitCode === null) await once(server, 'exit')
    clearTimeout(killed)
    await writeFile(join(home, 'server.log'), output.replace(/\?token=\S+/gu, '?token=[redacted]'))
  }
}
