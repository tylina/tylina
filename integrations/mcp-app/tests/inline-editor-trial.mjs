import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openIsolatedAppServer } from './codex-app-server-host.mjs'
import { createReferenceHost } from './reference-host.mjs'

const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-inline-e2e-')))
let host, connection
const initial = 'Inline Codex document.\r\n'
try {
  const working = join(root, 'empty'), folder = join(root, 'trial')
  await mkdir(working); await mkdir(folder, { mode: 0o700 })
  const file = join(folder, 'main.typ')
  await writeFile(join(folder, '.tylina-inline-trial'), 'Tylina inline trial v1\n')
  await writeFile(file, initial)
  const started = await openIsolatedAppServer(root, working, [
    fileURLToPath(new URL('../experimental/inline-trial.mjs', import.meta.url)), folder
  ])
  connection = started.connection
  const { threadId } = started
  const server = 'tylina'
  const invoke = ({ name, arguments: args }) => connection.request('mcpServer/tool/call',
    { threadId, server, tool: name, arguments: args })
  const inventory = await connection.request('mcpServerStatus/list', { threadId, serverName: server, detail: 'full' })
  const entry = inventory.data.find(e => e.name === server)
  assert.equal(entry.runtimeStatus, 'connected')
  const opener = entry.tools.tylina_open_editor_pilot
  assert.deepEqual(opener._meta.ui.visibility, ['model'])
  assert.deepEqual(entry.tools.tylina_inline_save._meta.ui.visibility, ['app'])
  const result = await invoke({ name: 'tylina_open_editor_pilot', arguments: {} })
  assert.deepEqual(result.structuredContent, { fixture: 'inline-pilot' })
  assert.deepEqual(result.content, [])
  const uri = opener._meta.ui.resourceUri
  const resource = await connection.request('mcpServer/resource/read', { threadId, server, uri })
  let saves = 0
  host = await createReferenceHost(resource.contents[0].text, result, async args => {
    if (args.name === 'tylina_inline_save') saves++
    return invoke(args)
  }, { secureOrigin: true })
  const { page, frame } = host
  await frame.locator('html[data-ready="true"]').waitFor()
  const text = frame.locator('.typst-text').filter({ hasText: 'Inline Codex document.' }).first()
  await text.waitFor()
  const rect = await text.boundingBox()
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await frame.getByTestId('document-input-bridge').focus()
  await page.keyboard.insertText(' Visual')
  await frame.locator('.typst-text').filter({ hasText: 'Visual' }).first().waitFor()
  assert.equal(await readFile(file, 'utf8'), initial)
  await frame.getByRole('button', { name: 'Review changes' }).click()
  await frame.getByRole('region', { name: 'Save review' }).getByText('Inline Codex document.', { exact: true }).waitFor()
  assert.equal(await readFile(file, 'utf8'), initial)
  assert.equal(saves, 0)
  await frame.getByRole('button', { name: 'Save changes' }).click()
  await frame.getByText('Saved in Codex.').waitFor()
  const saved = await readFile(file, 'utf8')
  assert.equal(saved.replace(' Visual', ''), initial)
  assert.equal(saves, 1)

  await frame.getByTestId('document-input-bridge').focus()
  await page.keyboard.press('ControlOrMeta+Z')
  await frame.locator('.typst-text').filter({ hasText: 'Visual' }).first().waitFor({ state: 'detached' })
  await frame.getByRole('button', { name: 'Review changes' }).click()
  await frame.getByRole('button', { name: 'Save changes' }).click()
  await frame.getByText('Saved in Codex.').waitFor()
  assert.equal(await readFile(file, 'utf8'), initial)
  assert.equal(saves, 2)

  await frame.getByTestId('document-input-bridge').focus()
  await page.keyboard.insertText(' Changed')
  await frame.getByRole('button', { name: 'Review changes' }).click()
  await frame.getByRole('button', { name: 'Save changes' }).waitFor()
  await writeFile(file, 'Concurrent human edit.\r\n')
  await frame.getByRole('button', { name: 'Save changes' }).click()
  await frame.getByText('The file changed outside this panel. Nothing was overwritten.').waitFor()
  assert.equal(await readFile(file, 'utf8'), 'Concurrent human edit.\r\n')
  assert.equal(saves, 3)
  assert.deepEqual(host.errors, [])
  console.log('PASS: real editor, review, CRLF save, Undo, and stale conflict through bundled Codex AppServer and AppBridge, without Tylina Desktop.')
} finally {
  await host?.browser.close()
  await connection?.close()
  await rm(root, { recursive: true, force: true })
}
