import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { mkdtemp, realpath, mkdir, rm, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { openIsolatedAppServer } from './codex-app-server-host.mjs'
import { createReferenceHost } from './reference-host.mjs'
import { VIEW_URI } from '../src/server.mjs'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { initialNote, manualNote, updatedNote, proposeNote } from '../experimental/research-note.mjs'

const enabled = process.env.TYLINA_TEST_SHARED_EDITOR_PROBE === '1'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

test('the synthetic editor is excluded from the production package allowlist', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.ok(manifest.files.includes('dist/view.html'))
  // Fail closed if the explicit files allowlist expands to the entire
  // generated dist, the experimental source, or test fixtures.
  assert.ok(manifest.files.every(path =>
    !/[?*]/.test(path) && !['dist', 'dist/', 'src', 'src/', '.'].includes(path)
      && !/(?:experimental|tests|editor-probe)/.test(path)))
})

for (const mode of ['MCP stdio', 'Codex AppServer']) for (const fixtureKind of ['Document draft', 'research note']) test(`single-resource shared ${fixtureKind} via ${mode} in an opaque official AppBridge sandbox`, {
  skip: !enabled || (mode === 'Codex AppServer' && process.env.TYLINA_TEST_CODEX_APP_SERVER !== '1'), timeout: 90000
}, async () => {
  let browser, connection, client, root
  const cli = fileURLToPath(new URL('./fixtures/editor-probe-server.mjs', import.meta.url))
  try {
    const packaged = await readFile(new URL('../dist/editor-probe.html', import.meta.url), 'utf8')
    const URI = `ui://tylina/editor-probe-v1-${digest(packaged)}.html`
    assert.notEqual(URI, VIEW_URI)
    let resource, invoke
    if (mode === 'Codex AppServer') {
      root = await realpath(await mkdtemp(join(tmpdir(), 'tylina-codex-editor-probe-')))
      const fixture = join(root, 'fixture')
      await mkdir(fixture)
      const opened = await openIsolatedAppServer(root, fixture, [cli])
      connection = opened.connection
      const threadId = opened.threadId
      const server = 'tylina'
      const inventory = await connection.request('mcpServerStatus/list', { threadId, serverName: server, detail: 'full' })
      const entry = inventory.data.find(item => item.name === server)
      assert.equal(entry.runtimeStatus, 'connected')
      assert.equal(entry.tools.tylina_open_synthetic_draft._meta.ui.resourceUri, URI)
      resource = await connection.request('mcpServer/resource/read', { threadId, server, uri: URI })
      invoke = ({ name, arguments: args }) => connection.request('mcpServer/tool/call', { threadId, server, tool: name, arguments: args })
    } else {
      client = new Client({ name: 'tylina-editor-probe-test-host', version: '1' })
      await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli], stderr: 'inherit' }))
      const inventory = await client.listTools()
      assert.equal(inventory.tools.find(t => t.name === 'tylina_open_synthetic_draft')._meta.ui.resourceUri, URI)
      resource = await client.readResource({ uri: URI })
      invoke = params => client.callTool(params)
    }
    assert.equal(resource.contents[0].uri, URI)
    assert.equal(resource.contents[0].mimeType, 'text/html;profile=mcp-app')
    const html = resource.contents[0].text
    assert.ok(Buffer.byteLength(html) < 9 * 1024 * 1024)
    assert.equal(digest(html), digest(packaged))
    const initial = await invoke({ name: 'tylina_open_synthetic_draft', arguments: fixtureKind === 'research note' ? { source: initialNote } : {} })
    const calls = []
    const requestedSources = []
    let firstRequest
    let commitCalls = 0, recoveryReads = 0
    const host = await createReferenceHost(html, initial, async params => {
      if (params.name === 'tylina_test_note_commit') {
        commitCalls++
        const receipt = await invoke(params)
        assert.equal(receipt.structuredContent.ownerRevision, 1)
        if (mode === 'Codex AppServer') throw Error('Fixture host lost the successful Apply response')
        return receipt
      }
      if (params.name === 'tylina_test_note_read_owner') recoveryReads++
      if (params.name !== 'tylina_test_draft_runtime') return invoke(params)
      firstRequest ??= structuredClone(params)
      calls.push(params.arguments.payload.payload.query.kind)
      requestedSources.push(params.arguments.payload.payload.workspace.files[0].contents)
      return invoke(params)
    }, { secureOrigin: true })
    browser = host.browser
    const { page, frame, errors, blockedRequests } = host
    await frame.locator('html[data-ready="true"]').waitFor()
    await frame.locator('.typst-doc').waitFor()
    assert.equal(await frame.locator('html').getAttribute('data-tylina-view'), 'editor-probe-v1')
    assert.equal(await frame.locator('iframe').count(), 0)
    assert.equal(await frame.locator('html').evaluate(() => location.origin), 'null')
    if (fixtureKind === 'research note') {
      await verifyResearchNote(frame, async () => (await invoke({ name: 'tylina_test_note_read_owner', arguments: {} })).structuredContent)
      assert.equal(commitCalls, 1)
      assert.equal(recoveryReads, mode === 'Codex AppServer' ? 1 : 0)
    } else {
      assert.match(await frame.locator('.typst-text').first().textContent(), /Packaged Tylina document/)
      const text = frame.locator('.typst-text').first()
      await text.scrollIntoViewIfNeeded()
      const bounds = await text.boundingBox()
      await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
      await frame.getByTestId('document-input-bridge').focus()
      await page.keyboard.insertText(' Visual')
      // The rendered document and source snapshot come from the actual shared editor.
      await frame.locator('.typst-text').filter({ hasText: 'Visual' }).waitFor()
      await frame.locator('html').evaluate(async () => {
        for (let i = 0; i < 100; i++) {
          if (window.savedDraft?.files?.['main.typ']?.includes(' Visual')) return
          await new Promise(resolve => setTimeout(resolve, 20))
        }
        throw Error('The in-memory draft was not updated')
      })
      const source = await frame.locator('html').evaluate(() => window.savedDraft.files['main.typ'])
      assert.equal(source.replace(' Visual', ''), 'Packaged Tylina document.')
      await frame.getByRole('button', { name: 'Show plain source' }).click()
      const plain = frame.getByRole('textbox', { name: 'Draft source (plain text)' })
      await plain.waitFor()
      assert.equal(await plain.inputValue(), source)
      await plain.fill('Packaged Tylina source draft.')
      await frame.locator('.typst-text').filter({ hasText: 'source draft' }).waitFor()
      await frame.locator('html').evaluate(async () => {
        for (let i = 0; i < 100; i++) {
          if (window.savedDraft?.files?.['main.typ'] === 'Packaged Tylina source draft.') return
          await new Promise(resolve => setTimeout(resolve, 20))
        }
        throw Error('The source edit draft was not updated')
      })
      // Native range selection and composition events use normal Chromium input.
      const originalSource = 'Packaged Tylina source draft.'
      const composedSource = 'Packaged Tylina source café.'
      await plain.focus()
      await plain.press('End')
      await plain.press('ArrowLeft')
      for (let i = 0; i < 'draft'.length; i++) await plain.press('Shift+ArrowLeft')
      assert.equal(await plain.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd)), 'draft')
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Input.imeSetComposition', { text: 'caf', selectionStart: 3, selectionEnd: 3 })
      assert.equal(await plain.inputValue(), 'Packaged Tylina source caf.')
      assert.equal(await frame.locator('html').evaluate(() => window.savedDraft.files['main.typ']), originalSource)
      await cdp.send('Input.insertText', { text: 'café' })
      await cdp.detach()
      await frame.locator('.typst-text').filter({ hasText: 'café' }).waitFor()
      const waitDraft = value => frame.locator('html').evaluate(async (_, source) => {
        for (let i = 0; i < 100; i++) {
          if (window.savedDraft?.files?.['main.typ'] === source) return
          await new Promise(resolve => setTimeout(resolve, 20))
        }
        throw Error('Expected source draft: ' + source)
      }, value)
      await waitDraft(composedSource)
      const primary = await frame.locator('html').evaluate(() => /Mac/i.test(navigator.platform)) ? 'Meta' : 'Control'
      await plain.press(primary + '+z')
      await waitDraft(originalSource)
      assert.equal(await plain.inputValue(), originalSource)
      await frame.locator('.typst-text').filter({ hasText: 'source draft' }).waitFor()
      await plain.press(primary + '+Shift+z')
      await waitDraft(composedSource)
      assert.equal(await plain.inputValue(), composedSource)
      await frame.locator('.typst-text').filter({ hasText: 'café' }).waitFor()
      assert.ok(!requestedSources.includes('Packaged Tylina source caf.'), 'uncommitted composition must stay local')
      assert.ok(calls.includes('compileToIncrementalSvgFrame'))
      assert.ok(calls.includes('documentTargetForHit'))
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(blockedRequests, [])
    // Optional dependency capability probes attempt eval, which CSP blocks.
    // Do not grant unsafe-eval; other blocked operations are regressions.
    const violations = await frame.locator('html').evaluate(() => window.probeCspViolations)
    assert.ok(violations.every(v => v.directive === 'script-src' && v.blocked === 'eval'),
      JSON.stringify(violations))
    // This fixture is not a general compiler or a file-edit tool.
    const unsupported = structuredClone(firstRequest)
    unsupported.arguments.payload.payload.workspace.files[0].contents = 'Different synthetic fixture.'
    assert.equal((await invoke(unsupported)).isError, true)
    const disk = structuredClone(firstRequest)
    disk.arguments.payload.payload.workspace.allowWorkspaceDisk = true
    assert.equal((await invoke(disk)).isError, true)
    if (root) assert.deepEqual(await readdir(join(root, 'fixture')), [])
  } finally {
    await browser?.close()
    await connection?.close()
    await client?.close()
    if (root) await rm(root, { recursive: true, force: true })
  }
})

async function verifyResearchNote(frame, owner) {
  await frame.locator('.typst-text').filter({ hasText: 'Synthetic research note' }).waitFor()
  await frame.locator('.typst-text').filter({ hasText: 'Synthetic citation' }).waitFor()
  await frame.getByRole('button', { name: 'Show plain source' }).click()
  const source = frame.getByRole('textbox', { name: 'Draft source (plain text)' })
  await source.waitFor()
  assert.equal(await source.inputValue(), initialNote)
  const preview = frame.getByRole('button', { name: 'Preview simulated revision' })
  const apply = frame.getByRole('button', { name: 'Apply to test document' })
  const status = frame.locator('#probe-note-status')
  const proposal = frame.locator('#probe-note-proposal')
  const waitDraft = expected => frame.locator('html').evaluate(async (_, value) => {
    for (let i = 0; i < 100; i++) {
      if (window.savedDraft?.files?.['main.typ'] === value) return
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    throw Error('Draft did not match the expected fixture')
  }, expected)
  assert.equal(await apply.isDisabled(), true)
  await source.fill(manualNote)
  await waitDraft(manualNote)
  await preview.click()
  await proposal.waitFor()
  assert.equal(await proposal.textContent(), proposeNote(manualNote))
  assert.equal(await source.inputValue(), manualNote)
  // A proposal must not overwrite a newer manual edit.
  await source.fill(updatedNote)
  await waitDraft(updatedNote)
  await apply.click()
  await status.filter({ hasText: 'Draft changed.' }).waitFor()
  assert.equal(await source.inputValue(), updatedNote)
  assert.deepEqual(await owner(), { source: initialNote, ownerRevision: 0 })
  assert.equal(await apply.isDisabled(), true)
  await preview.click()
  await proposal.waitFor()
  assert.equal(await proposal.textContent(), proposeNote(updatedNote))
  assert.equal(await source.inputValue(), updatedNote)
  assert.deepEqual(await owner(), { source: initialNote, ownerRevision: 0 })
  await apply.click()
  await status.filter({ hasText: 'Revision applied to the disposable test document.' }).waitFor()
  const revised = proposeNote(updatedNote)
  assert.deepEqual(await owner(), { source: revised, ownerRevision: 1 })
  await waitDraft(revised)
  await frame.locator('.typst-text').filter({ hasText: 'denotes velocity' }).first().waitFor()
  assert.equal(await source.inputValue(), revised)
  assert.match(revised, /Manual observation: verified\./)
  assert.ok(revised.includes('$d = v t$'))
  assert.ok(revised.includes('https://example.org/research-note'))
  // Preview works while the human draft is dirty and the store refuses saves.
  await frame.locator('html').evaluate(() => { window.probeRejectSaves = true })
  await source.fill(manualNote)
  await frame.locator('#web-notice').filter({ hasText: 'Synthetic draft storage paused' }).waitFor()
  await preview.click()
  await proposal.waitFor()
  assert.equal(await proposal.textContent(), proposeNote(manualNote))
  assert.equal(await source.inputValue(), manualNote)
  assert.equal(await frame.locator('html').evaluate(() => window.savedDraft?.files?.['main.typ']), revised)
  assert.deepEqual(await owner(), { source: revised, ownerRevision: 1 })
}
