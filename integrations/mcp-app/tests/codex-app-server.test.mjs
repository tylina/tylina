import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, realpath, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VIEW_URI } from '../src/server.mjs'
import { createReferenceHost } from './reference-host.mjs'
import { openIsolatedAppServer } from './codex-app-server-host.mjs'

const enabled = process.env.TYLINA_TEST_CODEX_APP_SERVER === '1'

test('Codex AppServer RPC + official AppBridge: mount and interact without an account or model', {
  skip: !enabled, timeout: 90000
}, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-codex-app-')))
  const fixture = join(root, 'fixture')
  let connection, browser
  const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url))
  try {
    await mkdir(fixture)
    await writeFile(join(fixture, 'main.typ'), '= Synthetic document\n\nFirst page.\n#pagebreak()\nSecond page.')
    const opened = await openIsolatedAppServer(root, fixture, [cli, '--workspace', fixture, '--main', 'main.typ'])
    connection = opened.connection
    const threadId = opened.threadId
    const server = 'tylina'
    const inventory = await connection.request('mcpServerStatus/list', { threadId, serverName: server, detail: 'full' })
    const entry = inventory.data.find(item => item.name === server)
    assert.equal(entry.runtimeStatus, 'connected')
    assert.equal(entry.tools.tylina_open_document._meta.ui.resourceUri, VIEW_URI)
    assert.deepEqual(entry.tools.tylina_preview_action._meta.ui.visibility, ['app'])
    assert.ok(entry.resources.some(item => item.uri === VIEW_URI && item.mimeType === 'text/html;profile=mcp-app'))

    const resource = await connection.request('mcpServer/resource/read', { threadId, server, uri: VIEW_URI })
    assert.equal(resource.contents[0].mimeType, 'text/html;profile=mcp-app')
    assert.equal(resource.contents[0].text, await readFile(new URL('../dist/view.html', import.meta.url), 'utf8'))
    const invoke = ({ name, arguments: args }) => connection.request('mcpServer/tool/call', {
      threadId, server, tool: name, arguments: args
    })
    const initial = await invoke({ name: 'tylina_open_document', arguments: {} })
    assert.equal(initial.structuredContent.pageCount, 2)
    const host = await createReferenceHost(resource.contents[0].text, initial, invoke)
    browser = host.browser
    const { frame, page, errors } = host
    await frame.locator('#page:not([hidden])').waitFor()
    assert.equal(await frame.locator('#page-label').textContent(), '1 / 2')
    assert.equal(await frame.locator('iframe').count(), 0)
    await frame.getByRole('button', { name: 'Next page' }).click()
    await frame.locator('#page[alt="Rendered page 2"]').waitFor()
    await frame.getByRole('button', { name: 'Use page as context' }).click()
    await frame.getByText('Page selection shared for the next Agent turn.').waitFor()
    const shared = await page.evaluate(() => window.sharedContext)
    assert.match(shared.content[0].text, /"page":2/)
    assert.ok(!JSON.stringify(shared).includes('Synthetic document'))
    await frame.getByRole('button', { name: 'Check', exact: true }).click()
    await frame.getByText('No compiler diagnostics.').waitFor()
    assert.deepEqual(errors, [])
    assert.equal(await readFile(join(fixture, 'main.typ'), 'utf8'), '= Synthetic document\n\nFirst page.\n#pagebreak()\nSecond page.')
  } finally {
    await browser?.close()
    await connection?.close()
    await rm(root, { recursive: true, force: true })
  }
})
