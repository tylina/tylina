import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openIsolatedAppServer } from './codex-app-server-host.mjs'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { createReferenceHost } from './reference-host.mjs'
import { connectedUnsaved, connectedVariant } from '../experimental/connected-fixture.mjs'

export async function openConnectedEditorFixture(configPath, applyInDesktop) {
  const client = new Client({ name: 'connected-editor-view-acceptance', version: '1' })
  let host, codex, scratch
  const pilot = process.env.TYLINA_TEST_EDITOR_PILOT === '1'
  const args = pilot ? [fileURLToPath(new URL('../src/cli.mjs', import.meta.url)), '--connection', configPath, '--editor-pilot', 'main.typ']
    : [fileURLToPath(new URL('./fixtures/editor-probe-server.mjs', import.meta.url)), configPath]
  try {
    let invoke, readResource, tools
    if (process.env.TYLINA_TEST_CONNECTED_VIEW_CODEX === '1') {
      scratch = await realpath(await mkdtemp(join(tmpdir(), 'tylina-desktop-view-codex-')))
      const fixture = join(scratch, 'empty')
      await mkdir(fixture)
      const { connection, threadId } = await openIsolatedAppServer(scratch, fixture, args, { projectScoped: pilot })
      codex = connection
      const server = 'tylina'
      const inventory = await codex.request('mcpServerStatus/list', { threadId, serverName: server, detail: 'full' })
      const entry = inventory.data.find(item => item.name === server)
      assert.equal(entry.runtimeStatus, 'connected')
      tools = Object.entries(entry.tools).map(([name, tool]) => ({ ...tool, name }))
      invoke = ({ name, arguments: input }) => codex.request('mcpServer/tool/call', { threadId, server, tool: name, arguments: input })
      readResource = uri => codex.request('mcpServer/resource/read', { threadId, server, uri })
    } else {
      await client.connect(new StdioClientTransport({ command: process.execPath, args, stderr: 'inherit' }))
      tools = (await client.listTools()).tools
      const instructions = client.getInstructions()
      if (pilot) assert.match(instructions, /ordinary request to edit.*open tylina_open_editor_pilot first/)
      else assert.doesNotMatch(instructions ?? '', /open tylina_open_editor_pilot first/)
      invoke = params => client.callTool(params)
      readResource = uri => client.readResource({ uri })
    }
    const open = tools.find(tool => tool.name === (pilot ? 'tylina_open_editor_pilot' : 'tylina_open_connected_fixture'))
    const hydration = tools.find(tool => tool.name === (pilot ? 'tylina_editor_pilot_source' : 'tylina_hydrate_connected_fixture'))
    assert.deepEqual(open._meta.ui.visibility, ['model'])
    assert.deepEqual(hydration._meta.ui.visibility, ['app'])
    const opener = { name: open.name, arguments: {} }
    const initial = await invoke(opener)
    assert.deepEqual(initial.structuredContent, { fixture: pilot ? 'connected-pilot' : 'connected-editor' })
    assert.deepEqual(initial.content, [])
    assert.ok(!JSON.stringify({ opener, initial }).includes(connectedUnsaved))
    const resource = await readResource(open._meta.ui.resourceUri)
    assert.equal(resource.contents[0].uri, open._meta.ui.resourceUri)
    let hydrationCalls = 0
    let proposal
    let candidate
    let proposalCalls = 0
    let panelStatusCalls = 0
    host = await createReferenceHost(resource.contents[0].text, initial, async params => {
      const result = await invoke(params)
      if (params.name === hydration.name) {
        hydrationCalls++
        assert.deepEqual(params.arguments, {})
        assert.deepEqual(result.content, [])
        assert.equal(result.structuredContent, undefined)
        assert.equal(result._meta.editorFixture.source, connectedUnsaved)
      } else if (params.name === (pilot ? 'tylina_editor_pilot_propose' : 'tylina_queue_connected_fixture')) {
        proposalCalls++
        candidate = params.arguments.source
        proposal = result.structuredContent?.proposalId
      } else if (params.name === 'tylina_editor_pilot_status') {
        assert.equal(params.arguments.proposalId, proposal)
        assert.deepEqual(result.content, [])
        panelStatusCalls++
      }
      return result
    }, { secureOrigin: true })
    const { frame, page } = host
    await frame.locator('html[data-ready="true"]').waitFor()
    const text = frame.locator('.typst-text').filter({ hasText: 'TYLINA-LIVE-ONLY' }).first()
    await text.waitFor()
    await frame.getByRole('button', { name: 'Show plain source' }).click()
    const source = frame.getByRole('textbox', { name: 'Draft source (plain text)' })
    assert.equal(await source.inputValue(), connectedUnsaved)
    assert.equal(hydrationCalls, 1)
    const bounds = await text.boundingBox()
    await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await frame.getByTestId('document-input-bridge').focus()
    await page.keyboard.insertText(connectedVariant)
    await frame.locator('.typst-text').filter({ hasText: 'Visual' }).first().waitFor()
    assert.equal((await source.inputValue()).replace(connectedVariant, ''), connectedUnsaved)
    await frame.getByRole('button', { name: 'Queue for Tylina review' }).click()
    await frame.getByText('Waiting for approval in Tylina Desktop. Not saved.').waitFor()
    assert.equal(typeof proposal, 'string')
    assert.equal(candidate.replace(connectedVariant, ''), connectedUnsaved)
    assert.equal(await page.evaluate(() => window.sharedContext), undefined)
    if (pilot) {
      const status = tools.find(tool => tool.name === 'tylina_editor_pilot_status')
      assert.deepEqual(status._meta.ui.visibility, ['app'])
      assert.equal(status.annotations.readOnlyHint, true)
      const foreign = await invoke({ name: status.name, arguments: { proposalId: '11111111-1111-4111-8111-111111111111' } })
      assert.equal(foreign.isError, true)
      await frame.getByRole('button', { name: 'Check review status' }).click()
      await frame.locator('button:not([disabled])').filter({ hasText: 'Check review status' }).waitFor()
      assert.equal(panelStatusCalls, 1)
    }
    await applyInDesktop({ proposal, candidate })
    if (pilot) {
      await frame.getByRole('button', { name: 'Check review status' }).click()
      await frame.getByRole('status').filter({ hasText: 'Applied and saved in Tylina Desktop.' }).waitFor()
      assert.equal(proposalCalls, 1)
      assert.equal(panelStatusCalls, 2)
    }
    assert.deepEqual(host.errors, [])
    assert.deepEqual(host.blockedRequests, [])
    return { proposal, candidate }
  } finally {
    await host?.browser.close()
    await client.close()
    await codex?.close()
    if (scratch) await rm(scratch, { recursive: true, force: true })
  }
}
