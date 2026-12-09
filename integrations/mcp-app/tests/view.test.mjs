import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { VIEW_URI } from '../src/server.mjs'

test('official MCP AppBridge host: user can navigate rendered pages, check, and export', { timeout: 60000 }, async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'tylina-mcp-view-'))
  const client = new Client({ name: 'tylina-browser-test', version: '1' })
  let browser
  try {
    await writeFile(join(workspace, 'main.typ'), '= Test preview\n\n#pagebreak()\nSecond page.')
    await client.connect(new StdioClientTransport({ command: process.execPath,
      args: [fileURLToPath(new URL('../src/cli.mjs', import.meta.url)), '--workspace', workspace, '--main', 'main.typ'], stderr: 'inherit' }))
    const document = await client.readResource({ uri: VIEW_URI })
    const initial = await client.callTool({ name: 'tylina_open_document', arguments: {} })
    const adapter = await build({ stdin: { contents: `
      import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
      window.startHost = async (html, initial) => {
        const iframe = document.createElement('iframe');
        iframe.id = 'view'; iframe.setAttribute('sandbox','allow-scripts');
        iframe.style.cssText = 'width:760px;height:700px;border:0';
        document.body.appendChild(iframe);
        const bridge = new AppBridge(null, {name:'Tylina test host',version:'1'}, {serverTools:{},updateModelContext:{text:{}}},
          {hostContext:{locale:'en-US',theme:'light',displayMode:'inline',availableDisplayModes:['inline','fullscreen']}});
        window.updateHost = (context) => bridge.setHostContext(context);
        bridge.onrequestdisplaymode = async ({mode}) => ({mode});
        bridge.onupdatemodelcontext = async (params) => { window.sharedContext = params; return {}; };
        bridge.oncalltool = (params) => window.invokeMcp(params);
        bridge.oninitialized = () => {
          void bridge.sendToolInput({arguments:{}}).then(() => bridge.sendToolResult(initial));
        };
        await bridge.connect(new PostMessageTransport(iframe.contentWindow,iframe.contentWindow));
        iframe.srcdoc = html;
      };
    `, resolveDir: process.cwd() }, bundle: true, write: false, format:'iife', platform:'browser', minify:true })
    browser = await chromium.launch({ headless: true })
    const page = await browser.newPage({ viewport: { width: 800, height: 760 } })
    const errors = []
    page.on('pageerror', error => errors.push(String(error)))
    await page.exposeFunction('invokeMcp', params => client.callTool(params))
    await page.setContent('<!doctype html><html><body></body></html>')
    await page.addScriptTag({ content: adapter.outputFiles[0].text })
    await page.evaluate(async ({ html, initial }) => window.startHost(html, initial), { html: document.contents[0].text, initial })
    const frame = page.frameLocator('#view')
    await frame.locator('#page:not([hidden])').waitFor()
    assert.equal(await frame.locator('#page-label').textContent(), '1 / 2')
    await frame.getByRole('button', { name: 'Next page' }).click()
    await frame.locator('#page[alt="Rendered page 2"]').waitFor()
    assert.equal(await frame.locator('#page-label').textContent(), '2 / 2')
    await frame.getByRole('button', {name:'Use page as context'}).click()
    await frame.getByText('Page selection shared for the next Agent turn.').waitFor()
    const shared = await page.evaluate(() => window.sharedContext)
    assert.match(shared.content[0].text, /"page":2/)
    assert.equal(shared.content.length,1)
    await frame.getByRole('button', { name: 'Zoom in' }).click()
    assert.equal(await frame.locator('#zoom').textContent(), '125%')
    await frame.getByRole('button', { name: 'Check', exact: true }).click()
    await frame.getByText('No compiler diagnostics.').waitFor()
    await frame.getByLabel('PDF destination').fill('app-export.pdf')
    await frame.getByRole('button', { name: 'Export PDF' }).click()
    await frame.locator('#status').filter({ hasText: /export|app-export\.pdf/i }).waitFor()
    assert.equal((await readFile(join(workspace, 'app-export.pdf'))).subarray(0,5).toString(), '%PDF-')
    await writeFile(join(workspace, 'main.typ'), '#undefined_function()')
    await frame.getByRole('button', { name: 'Refresh' }).click()
    await frame.getByText('No renderable document.', { exact: false }).waitFor()
    await page.evaluate(() => window.updateHost({locale:'zh-CN',theme:'dark',displayMode:'inline',availableDisplayModes:['inline','fullscreen']}))
    await frame.getByRole('button', { name: '全屏', exact: true }).click()
    await frame.getByRole('button', { name: '退出全屏', exact: true }).waitFor()
    assert.equal(await frame.locator('html').getAttribute('data-theme'), 'dark')
    assert.equal(await frame.locator('html').getAttribute('lang'), 'zh-CN')
    assert.deepEqual(errors, [])
  } finally { await browser?.close(); await client.close(); await rm(workspace, { recursive: true, force: true }) }
})
