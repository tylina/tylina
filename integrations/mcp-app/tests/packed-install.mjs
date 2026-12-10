// Real install acceptance for the package consumers would receive. No symlink
// or workspace checkout is used by the MCP server process.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir, rename } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const integration = fileURLToPath(new URL('../', import.meta.url))
const npmCli = process.env.npm_execpath
assert.ok(npmCli, 'Run via npm run test:packed-install')
const root = await mkdtemp(join(tmpdir(), 'tylina-mcp-packed-'))
let client
try {
  const packed = join(root, 'packed')
  const consumer = join(root, 'consumer')
  const workspace = join(root, 'synthetic-note')
  const config = join(root, 'user.npmrc')
  const globalConfig = join(root, 'global.npmrc')
  await Promise.all([mkdir(packed), mkdir(consumer), mkdir(workspace), writeFile(config, ''), writeFile(globalConfig, '')])
  await writeFile(join(consumer, 'package.json'), JSON.stringify({ name: 'tylina-mcp-pack-smoke', version: '0.0.0', private: true }))
  const npmArgs = ['--userconfig', config, '--globalconfig', globalConfig, '--registry', 'https://registry.npmjs.org']
  // No inherited npm authentication/configuration; public registry only.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^npm_/i.test(key) && !/^node_auth_token$/i.test(key)))
  const npm = (cwd, args) => execFileSync(process.execPath, [npmCli, ...npmArgs, ...args], {
    cwd, env, encoding: 'utf8', timeout: 240000, maxBuffer: 8 * 1024 * 1024
  })
  npm(integration, ['pack', '--pack-destination', packed])
  const tarballs = (await readdir(packed)).filter(name => name.endsWith('.tgz'))
  assert.equal(tarballs.length, 1)
  npm(consumer, ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline', resolve(packed, tarballs[0])])
  const installed = join(consumer, 'node_modules', 'tylina-mcp')
  const manifest = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'))
  assert.equal(manifest.name, 'tylina-mcp')
  assert.equal(manifest.license, 'MIT')
  assert.ok((await readFile(join(installed, 'LICENSE'), 'utf8')).includes('MIT License'))
  assert.ok((await readFile(join(installed, 'dist', 'THIRD_PARTY_NOTICES.txt'), 'utf8')).includes('@modelcontextprotocol/ext-apps'))
  const nativeName = process.platform === 'win32' && process.arch === 'x64'
    ? '@orangex4/tylina-native-win32-x64' : `tylina-native-${process.platform}-${process.arch}`
  const sdk = JSON.parse(await readFile(join(consumer, 'node_modules', 'tylina-sdk', 'package.json'), 'utf8'))
  const native = JSON.parse(await readFile(join(consumer, 'node_modules', nativeName, 'package.json'), 'utf8'))
  assert.equal(sdk.version, manifest.dependencies['tylina-sdk'])
  assert.equal(native.version, sdk.version)
  const run = ['exec', '--no', '--', 'tylina-mcp']
  assert.match(npm(consumer, [...run, '--help']), /--workspace.*--main/)
  assert.equal(npm(consumer, [...run, '--version']).trim(), manifest.version)
  const source = `#set page(width: 320pt, height: 220pt)
= Synthetic research note
For constant velocity, distance is $d = v t$.

Reference: #link("https://example.org/research-note")[Synthetic citation].
#pagebreak()
Manually reviewed observation: café.
`
  await writeFile(join(workspace, 'main.typ'), source)
  client = new Client({ name: 'tylina-clean-install-smoke', version: '1' })
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [npmCli, ...npmArgs, ...run, '--workspace', workspace, '--main', 'main.typ'],
    cwd: consumer, env, stderr: 'inherit'
  }))
  const call = (name, args = {}) => client.callTool({ name, arguments: args })
  const tools = await client.listTools()
  const open = tools.tools.find(tool => tool.name === 'tylina_open_document')
  const uri = open._meta.ui.resourceUri
  const resource = await client.readResource({ uri })
  assert.equal(resource.contents[0].mimeType, 'text/html;profile=mcp-app')
  assert.match(resource.contents[0].text, /Tylina MCP View third-party notices/)
  const summary = await call('tylina_open_document')
  assert.equal(summary.structuredContent.valid, true)
  assert.equal(summary.structuredContent.pageCount, 2)
  // Real non-UI MCP client uses the original command gateway.
  const info = await call('tylina', { command: 'workspace.info', args: {} })
  assert.equal(info.structuredContent.mainFile, 'main.typ')
  const fallback = await call('tylina', { command: 'render.summary', args: {} })
  assert.equal(fallback.structuredContent.pageCount, 2)
  const page = await call('tylina_preview_action', { action: 'page', page: 1, ppi: 72 })
  assert.equal(page.structuredContent.page, 1)
  assert.ok(page.content.some(content => content.type === 'image' && content.mimeType === 'image/png'))
  const check = await call('tylina_preview_action', { action: 'validate' })
  assert.equal(check.structuredContent.valid, true)
  const output = await call('tylina_export_pdf', { destination: 'research-note.pdf' })
  assert.equal(output.isError ?? false, false, JSON.stringify(output))
  assert.equal((await readFile(join(workspace, 'research-note.pdf'))).subarray(0, 5).toString(), '%PDF-')
  assert.equal(await readFile(join(workspace, 'main.typ'), 'utf8'), source)
  await client.close()
  client = undefined
  // Missing optional platform package should fail with a usable diagnostic.
  // This only moves a dependency inside the disposable consumer directory.
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(join(consumer, 'node_modules', nativeName), join(root, 'runtime-omitted'))
      break
    } catch (error) {
      // Windows can briefly retain an executable handle after stdio closes.
      if (attempt >= 10 || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error
      await delay(100)
    }
  }
  assert.throws(() => npm(consumer, [...run, '--workspace', workspace, '--main', 'main.typ']),
    error => error.status === 1 && String(error.stderr).includes(`${nativeName}@${sdk.version}`)
      && String(error.stderr).includes('Install optional dependencies'))
  console.log(`Clean installed preview verified: ${manifest.name}@${manifest.version}, SDK ${sdk.version} (${sdk.license}), ${nativeName}@${native.version} (${native.license})`)
} finally {
  await client?.close()
  await rm(root, { recursive: true, force: true })
}
