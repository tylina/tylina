import { verifyEditAnimation } from '../../../../integrations/dsh-tylina/tests/edit-animation.mjs'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const require = createRequire(join(root, 'apps/desktop/package.json'))
const { _electron, expect } = require('@playwright/test')
const { Client } = require('@modelcontextprotocol/client')
const { StdioClientTransport, getDefaultEnvironment } = require('@modelcontextprotocol/client/stdio')
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-external-connection-ui-')))
const project = join(directory, 'project'), configPath = join(directory, 'tylina.mcp.json')
await mkdir(project)
await writeFile(join(project, 'main.typ'), 'Human and Agent write together.')
await writeFile(join(project, 'source.pdf'), createTextPdf('External MCP imported this evidence.'))
if (process.env.TYLINA_PACKAGED_EXECUTABLE) {
  const { createCanvas, loadImage } = require('@napi-rs/canvas')
  const fixture = await loadImage(join(
    root,
    'integrations/tylina-skill/resources/template-previews/scenarios/longform/report.png'
  ))
  const canvas = createCanvas(fixture.width * 3, fixture.height * 3)
  const context = canvas.getContext('2d')
  context.drawImage(fixture, 0, 0, canvas.width, canvas.height)
  await writeFile(join(project, 'scan.pdf'), createJpegPdf(canvas.toBuffer('image/jpeg'), canvas.width, canvas.height))
}
const env = { ...process.env, TYLINA_USER_DATA_DIR: join(directory, 'app-data'),
  TYLINA_TINYMIST_SIDECAR: join(root, 'target/release/tylina-tinymist') }
const packaged = process.env.TYLINA_PACKAGED_EXECUTABLE
const testReviewedEdit = process.env.TYLINA_TEST_REVIEWED_EDIT === '1'
const testConnectedView = process.env.TYLINA_TEST_CONNECTED_VIEW === '1'
if (packaged) delete env.TYLINA_TINYMIST_SIDECAR
delete env.ELECTRON_RUN_AS_NODE
let application, client, oldOuter, freshOuter, mcpStderr = ''
try {
  application = await _electron.launch({ executablePath: packaged ?? require('electron'),
    args: [...(packaged ? [] : [join(root, 'apps/desktop')]), join(project, 'main.typ')], env, timeout: 60_000 })
  const page = await application.firstWindow(), errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  // The application, IPC, renderer owner and MCP process are real. Replace only OS dialog
  // responses so this acceptance can choose a temporary private file without desktop automation.
  await application.evaluate(({ dialog }, configPath) => {
    globalThis.connectionDialogs = []
    globalThis.connectionAction = 'export'
    dialog.showMessageBox = async (_window, options) => {
      globalThis.connectionDialogs.push(options)
      return { response: globalThis.connectionAction === 'revoke' ? 1 : 0, checkboxChecked: false }
    }
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: configPath })
  }, configPath)
  const bounds = await page.locator('.documentChromeSurface').boundingBox()
  await page.mouse.move(bounds.x + bounds.width - 10, bounds.y + 12)
  await page.locator('.agentButton').click()
  const connect = page.getByRole('button', { name: /^(Connect external Agent|连接外部 Agent)$/ })
  await expect(connect).toBeVisible()
  await page.screenshot({ path: join(directory, 'connection-button.png') })
  await connect.click()
  await expect.poll(async () => { try { return JSON.parse(await readFile(configPath, 'utf8')).mcpServers.tylina.type } catch { return null } }).toBe('stdio')
  const definition = JSON.parse(await readFile(configPath, 'utf8')).mcpServers.tylina
  const dialogs = await application.evaluate(() => globalThis.connectionDialogs)
  assert.equal(dialogs.length, 1)
  assert.match(dialogs[0].buttons[0], /Export MCP|导出 MCP/)
  client = new Client({ name: 'external-connection-acceptance', version: '1.0.0' })
  const transport = new StdioClientTransport({ ...definition,
    env: { ...getDefaultEnvironment(), ...definition.env }, stderr: 'pipe' })
  transport.stderr.on('data', chunk => { mcpStderr += chunk.toString() })
  await client.connect(transport)
  assert.deepEqual((await client.listTools()).tools.map(({ name }) => name), ['tylina'])
  const callTool = (command, args = {}) => client.callTool({
    name: 'tylina',
    arguments: { command, args }
  })
  const call = async (command, args = {}) => {
    const result = await callTool(command, args)
    if (result.isError) {
      throw new Error(result.content.filter(item => item.type === 'text').map(item => item.text).join('\n'))
    }
    return result.structuredContent
  }
  assert.equal(await readFile(join(project, 'main.typ'), 'utf8'), 'Human and Agent write together.')
  const imported = await call('document.import', {
    source: 'source.pdf',
    destination: 'source.md'
  })
  assert.equal(imported.status, 'written')
  assert.match(await readFile(join(project, 'source.md'), 'utf8'), /External MCP imported this evidence\./)
  if (packaged) {
    const recognized = await call('document.import', {
      source: 'scan.pdf',
      destination: 'scan.md',
      ocr: { languages: ['eng'], maxPages: 1, rasterPpi: 144 }
    })
    assert.equal(recognized.status, 'written', JSON.stringify(recognized))
    assert.equal(recognized.receipt.ocr?.provider, 'tesseract.js', JSON.stringify(recognized))
    assert.match((await readFile(join(project, 'scan.md'), 'utf8')).replaceAll(/\s+/gu, ' '), /Report title/i)
  }
  assert.equal((await call('document.validate')).valid, true)
  const rendered = await client.callTool({ name: 'tylina', arguments: {
    command: 'render.page', args: { page: 1, ppi: 72 }
  } })
  assert.notEqual(rendered.isError, true)
  assert.ok(rendered.content.some(item => item.type === 'image'), 'The actual application must return a rendered image')
  await writeFile(join(project, 'main.typ'), 'People and Agent write together.')
  await call('view.set', { target: 'mode', value: 'split' })
  await expect(page.getByTestId('monaco-source-editor')).toContainText('People and Agent write together.')
  await call('view.set', { target: 'mode', value: 'document' })
  await call('workspace.save')
  await expect.poll(() => readFile(join(project, 'main.typ'), 'utf8')).toBe('People and Agent write together.')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 30_000 })
  const bridge = page.getByTestId('document-input-bridge')
  await bridge.focus()
  await page.keyboard.press('ControlOrMeta+Z')
  await expect.poll(() => readFile(join(project, 'main.typ'), 'utf8')).toBe('Human and Agent write together.')
  await verifyEditAnimation({ frame: page, expect, call: callTool,
    writeSource: (text) => writeFile(join(project, 'main.typ'), text),
    screenshot: (view) => page.screenshot({ path: join(directory, `animation-${view}.png`) })
  })
  await writeFile(join(project, 'main.typ'), 'People and Agent write together.')
  await call('view.set', { target: 'mode', value: 'split' })
  await expect(page.getByTestId('monaco-source-editor')).toContainText('People and Agent write together.')
  await call('view.set', { target: 'mode', value: 'document' })
  const reviewButton = page.getByRole('button', { name: /^(Review proposed edit|审阅修改)$/ })
  const connectOuter = async () => {
    const outer = new Client({ name: 'connected-app-wrapper-acceptance', version: '1' })
    await outer.connect(new StdioClientTransport({ command: process.execPath,
      args: [join(root, 'integrations/mcp-app/src/cli.mjs'), '--connection', configPath], stderr: 'inherit' }))
    const tools = (await outer.listTools()).tools
    for (const name of ['tylina_review_source', 'tylina_propose_edit', 'tylina_review_status']) assert.ok(tools.some(t => t.name === name), name)
    assert.ok(!tools.some(t => /apply/.test(t.name)))
    assert.equal(tools.find(t => t.name === 'tylina_propose_edit').annotations.readOnlyHint, false)
    assert.equal(tools.find(t => t.name === 'tylina_review_status').annotations.readOnlyHint, true)
    return outer
  }
  const reviewedCall = async (outer, name, args) => {
    const result = await outer.callTool({ name, arguments: args })
    assert.equal(Boolean(result.isError), false, JSON.stringify(result.content))
    return result.structuredContent
  }
  const sourceForReview = (outer) => reviewedCall(outer, 'tylina_review_source', { file: 'main.typ' })
  const reviewStatus = (outer, proposalId) => reviewedCall(outer, 'tylina_review_status', { proposalId })
  const queueReview = async (outer, source) => {
    const revision = await sourceForReview(outer)
    assert.equal(typeof revision.expectedSourceRevision, 'number')
    return reviewedCall(outer, 'tylina_propose_edit', { ...revision, source })
  }
  let oldProposal
  if (testReviewedEdit) {
    oldOuter = await connectOuter()
    oldProposal = await queueReview(oldOuter, 'This suggestion must be revoked.')
    assert.equal((await reviewStatus(oldOuter, oldProposal.proposalId)).status.state, 'pending')
    await expect(reviewButton).toBeVisible()
    await expect(page.getByRole('dialog', { name: /^(Review external agent edit|审阅外部 Agent 的修改)$/ })).toBeHidden()
    assert.equal(await readFile(join(project, 'main.typ'), 'utf8'), 'People and Agent write together.')
    // At this point no review request or status request remains open.
  }
  await application.evaluate(() => { globalThis.connectionAction = 'revoke' })
  await connect.click()
  await expect.poll(async () => (await application.evaluate(() => globalThis.connectionDialogs)).length).toBe(2)
  await expect.poll(async () => {
    const result = await client.callTool({ name: 'tylina', arguments: { command: 'workspace.info' } })
    return result.isError
  }).toBe(true)
  const revokedEdit = await client.callTool({ name: 'tylina', arguments: {
    command: 'document.setMain', args: { file: 'main.typ' }
  } })
  assert.equal(revokedEdit.isError, true)
  assert.equal(await readFile(join(project, 'main.typ'), 'utf8'), 'People and Agent write together.')
  if (testReviewedEdit) {
    await expect(reviewButton).toBeHidden()
    const revokedStatus = await oldOuter.callTool({ name: 'tylina_review_status', arguments: { proposalId: oldProposal.proposalId } })
    assert.equal(revokedStatus.isError, true)
    await rm(configPath)
    await application.evaluate(() => { globalThis.connectionAction = 'export' })
    await connect.click()
    await expect.poll(async () => { try { return JSON.parse(await readFile(configPath, 'utf8')).mcpServers.tylina.type } catch { return null } }).toBe('stdio')
    const fresh = JSON.parse(await readFile(configPath, 'utf8')).mcpServers.tylina
    assert.notEqual(fresh.env.TYLINA_MCP_CONTROL_TOKEN, definition.env.TYLINA_MCP_CONTROL_TOKEN)
    freshOuter = await connectOuter()
    assert.equal((await reviewStatus(freshOuter, oldProposal.proposalId)).status, null)
    const baseline = 'People and Agent write together.\r\n'
    await writeFile(join(project, 'main.typ'), baseline)
    await expect.poll(async () => (await sourceForReview(freshOuter)).source).toBe(baseline)
    const proposal = await queueReview(freshOuter, 'People and Agent reviewed this together.\n')
    await expect(reviewButton).toBeVisible()
    await reviewButton.click()
    const review = page.getByRole('dialog', { name: /^(Review external agent edit|审阅外部 Agent 的修改)$/ })
    await expect(review.getByRole('heading')).toBeFocused()
    await expect(review.locator('[data-kind="removed"]')).toContainText('People and Agent write together.')
    await expect(review.locator('[data-kind="added"]')).toContainText('People and Agent reviewed this together.')
    await expect(review.locator('[data-kind="added"] small')).toHaveText('CRLF')
    assert.equal(await readFile(join(project, 'main.typ'), 'utf8'), baseline)
    await review.getByRole('button', { name: /^(Apply edit|应用修改)$/ }).click()
    await expect.poll(async () => (await reviewStatus(freshOuter, proposal.proposalId)).status)
      .toEqual({ state: 'applied', saved: true })
    await expect.poll(() => readFile(join(project, 'main.typ'), 'utf8')).toBe('People and Agent reviewed this together.\r\n')
    await bridge.focus()
    await page.keyboard.press('ControlOrMeta+Z')
    await expect.poll(() => readFile(join(project, 'main.typ'), 'utf8')).toBe(baseline)
    const stale = await queueReview(freshOuter, 'The stale agent version.\n')
    const human = 'Human revised the document first.\r\n'
    await writeFile(join(project, 'main.typ'), human)
    await expect.poll(async () => (await sourceForReview(freshOuter)).source).toBe(human)
    await reviewButton.click()
    await review.getByRole('button', { name: /^(Apply edit|应用修改)$/ }).click()
    await expect.poll(async () => (await reviewStatus(freshOuter, stale.proposalId)).status)
      .toEqual({ state: 'failed' })
    assert.equal(await readFile(join(project, 'main.typ'), 'utf8'), human)
    if (testConnectedView) {
      const { openConnectedEditorFixture } = await import('../../../../integrations/mcp-app/tests/connected-editor-acceptance.mjs')
      const { connectedBaseline, connectedUnsaved } = await import('../../../../integrations/mcp-app/experimental/connected-fixture.mjs')
      await writeFile(join(project, 'main.typ'), connectedBaseline)
      await expect.poll(async () => (await sourceForReview(freshOuter)).source).toBe(connectedBaseline)
      await reviewedCall(freshOuter, 'tylina', { command: 'view.set', args: { target: 'mode', value: 'split' } })
      const desktopSource = page.getByTestId('monaco-source-editor')
      await expect(desktopSource).toContainText(connectedBaseline)
      await desktopSource.click({ position: { x: 100, y: 12 } })
      // Freeze the real Desktop renderer's debounce while making a normal edit.
      // Only the test clock is virtual; the renderer, owner, input and disk are real.
      await page.clock.install()
      await page.clock.pauseAt(new Date(Date.now() + 1000))
      try {
        await page.keyboard.press('End')
        await page.keyboard.insertText(' TYLINA-LIVE-ONLY')
        await page.clock.runFor(125)
        await expect.poll(async () => (await sourceForReview(freshOuter)).source).toBe(connectedUnsaved)
        assert.equal(await readFile(join(project, 'main.typ'), 'utf8'), connectedBaseline)
        await openConnectedEditorFixture(configPath, async embedded => {
          const status = await reviewStatus(freshOuter, embedded.proposal)
          assert.deepEqual(status.status, { state: 'pending' })
          assert.equal(await readFile(join(project, 'main.typ'), 'utf8'), connectedBaseline)
          await reviewButton.click({ force: true })
          await review.getByRole('button', { name: /^(Apply edit|应用修改)$/ }).click({ force: true })
          await expect.poll(async () => (await reviewStatus(freshOuter, embedded.proposal)).status)
            .toEqual({ state: 'applied', saved: true })
          assert.equal(await readFile(join(project, 'main.typ'), 'utf8'), embedded.candidate)
        })
      } finally { await page.clock.resume() }
      await bridge.focus()
      await page.keyboard.press('ControlOrMeta+Z')
      await expect.poll(() => readFile(join(project, 'main.typ'), 'utf8')).toBe(connectedUnsaved)
      console.log('PASS: actual Desktop unsaved text hydrated the real editor AppBridge View via UI-only metadata, and a visual edit was approved and undone in Desktop.')
    }
    console.log('PASS: Standard MCP through the production wrapper into real Desktop review survives request completion, disappears on idle revoke, applies once with exact CRLF and Undo, and preserves a later human edit.')
  }
  assert.deepEqual(errors, [])
  await page.screenshot({ path: join(directory, 'revoked-and-undone.png') })
  console.log(`PASS: real Electron button exported a usable MCP grant, observed native editing without an AI session, revoked document queries/mutations and preserved Undo; ${directory}`)
} catch (error) {
  if (application) await (await application.firstWindow()).screenshot({ path: join(directory, 'failure.png') }).catch(() => undefined)
  if (mcpStderr) console.error(mcpStderr)
  throw error
} finally {
  await oldOuter?.close()
  await freshOuter?.close()
  await client?.close()
  await application?.close()
  await rm(configPath, { force: true })
}

function createTextPdf(text) {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`
  return createPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ])
}

function createJpegPdf(jpeg, width, height) {
  const draw = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`
  return createPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
    { header: `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, bytes: jpeg }
  ])
}

function createPdf(objects) {
  const chunks = [Buffer.from('%PDF-1.4\n%\xff\xff\xff\xff\n', 'latin1')]
  const offsets = [0]
  let length = chunks[0].length
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(length)
    const object = objects[index]
    const header = Buffer.from(`${index + 1} 0 obj\n${typeof object === 'string' ? object : `${object.header}\nstream\n`}`)
    const footer = Buffer.from(typeof object === 'string' ? '\nendobj\n' : '\nendstream\nendobj\n')
    chunks.push(header)
    length += header.length
    if (typeof object !== 'string') { chunks.push(object.bytes); length += object.bytes.length }
    chunks.push(footer)
    length += footer.length
  }
  const xref = length
  chunks.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`))
  chunks.push(Buffer.from(offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')))
  chunks.push(Buffer.from(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`))
  return Buffer.concat(chunks)
}
