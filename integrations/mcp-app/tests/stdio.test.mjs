import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { VIEW_URI } from '../src/server.mjs'

test('real stdio workspace: discover standard App, preview, validate and export without overwriting', { timeout: 60000 }, async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'tylina-mcp-app-'))
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [fileURLToPath(new URL('../src/cli.mjs', import.meta.url)), '--workspace', workspace, '--main', 'main.typ'], stderr: 'inherit' })
  const client = new Client({ name: 'tylina-mcp-app-test', version: '1' })
  try {
    await writeFile(join(workspace, 'main.typ'), '= Tylina MCP App\n\nPreview text.\n#pagebreak()\nSecond page.')
    await client.connect(transport)
    const { tools } = await client.listTools()
    assert.deepEqual(tools.map(tool => tool.name).sort(), ['tylina', 'tylina_export_pdf', 'tylina_open_document', 'tylina_preview_action'])
    const open = tools.find(tool => tool.name === 'tylina_open_document')
    assert.equal(open._meta.ui.resourceUri, VIEW_URI)
    assert.deepEqual(open._meta.ui.visibility, ['model'])
    assert.deepEqual(tools.find(tool => tool.name === 'tylina_export_pdf')._meta.ui.visibility, ['app'])
    const resources = await client.listResources()
    assert.ok(resources.resources.some(r => r.uri === VIEW_URI))
    const resource = await client.readResource({ uri: VIEW_URI })
    assert.equal(resource.contents[0].mimeType, 'text/html;profile=mcp-app')
    assert.match(resource.contents[0].text, /Tylina document preview/)
    assert.doesNotMatch(resource.contents[0].text, /TYLINA_APP_SCRIPT/)
    assert.match(resource.contents[0].text, /Tylina MCP View third-party notices/)
    assert.match(resource.contents[0].text, /@modelcontextprotocol\/ext-apps@2\.0\.4/)
    const call = (name, args = {}) => client.callTool({ name, arguments: args })
    const summary = await call('tylina_open_document')
    assert.equal(summary.structuredContent.valid, true)
    assert.equal(summary.structuredContent.pageCount, 2)
    const page = await call('tylina_preview_action', { action: 'page', page: 2, ppi: 72 })
    assert.equal(page.structuredContent.page, 2)
    assert.ok(page.content.some(content => content.type === 'image' && content.mimeType === 'image/png'))
    const check = await call('tylina_preview_action', { action: 'validate' })
    assert.equal(check.structuredContent.valid, true)
    // Verify the original command gateway on a non-App client.
    const info = await call('tylina', { command: 'workspace.info', args: {} })
    assert.equal(info.structuredContent.mainFile, 'main.typ')
    const output = await call('tylina_export_pdf', { destination: 'output.pdf' })
    assert.equal(output.isError ?? false, false, JSON.stringify(output))
    const original = await readFile(join(workspace, 'output.pdf'))
    assert.equal(original.subarray(0, 5).toString(), '%PDF-')
    const repeated = await call('tylina_export_pdf', { destination: 'output.pdf' })
    assert.equal(repeated.isError, true)
    assert.deepEqual(await readFile(join(workspace, 'output.pdf')), original)
    try {
      const traversal = await call('tylina_export_pdf', { destination: '../outside.pdf' })
      assert.equal(traversal.isError, true)
    } catch (error) {
      assert.match(String(error), /invalid|canonical|argument|path/i)
    }
    await writeFile(join(workspace, 'main.typ'), '#undefined_function()')
    const invalid = await call('tylina_preview_action', { action: 'validate' })
    assert.equal(invalid.structuredContent.valid, false)
  } finally { await client.close(); await rm(workspace, { recursive: true, force: true }) }
})

test('explicit connection config forwards to an existing Tylina command endpoint', { timeout: 60000 }, async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'tylina-mcp-connection-'))
  const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url))
  const client = new Client({ name: 'tylina-connected-test', version: '1' })
  try {
    await writeFile(join(workspace, 'main.typ'), '= Existing endpoint')
    const config = join(workspace, 'private-mcp.json')
    await writeFile(config, JSON.stringify({mcpServers:{tylina:{command:process.execPath,args:[cli,'--workspace',workspace,'--main','main.typ']}}}))
    await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,'--connection',config],stderr:'inherit'}))
    const nestedTools = (await client.listTools()).tools
    assert.ok(!nestedTools.some(tool => /^tylina_(review_|propose_)/.test(tool.name)))
    assert.ok(!nestedTools.find(tool => tool.name === 'tylina').inputSchema.properties.command.enum.some(command => command.startsWith('review.')))
    const preview = await client.callTool({name:'tylina_open_document',arguments:{}})
    assert.equal(preview.structuredContent.pageCount,1)
    const check = await client.callTool({name:'tylina_preview_action',arguments:{action:'validate'}})
    assert.equal(check.structuredContent.valid,true)
  } finally { await client.close(); await rm(workspace,{recursive:true,force:true}) }
})
