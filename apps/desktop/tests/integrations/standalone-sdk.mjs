import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const run = promisify(execFile)
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-standalone-sdk-')))
const require = createRequire(join(root, 'integrations/npm-sdk/package.json'))
const { Client } = require('@modelcontextprotocol/client')
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio')
const env = { ...process.env }
delete env.TYLINA_MCP_URL; delete env.TYLINA_MCP_TOKEN
let client, transport
try {
  const packed = []
  for (const name of ['sdk', `native-${process.platform}-${process.arch}`]) {
    const { stdout } = await run('npm', ['pack', join(root, 'release/npm', name), '--pack-destination', directory, '--json', '--ignore-scripts'], { cwd: directory, env })
    packed.push(join(directory, JSON.parse(stdout)[0].filename))
  }
  await writeFile(join(directory, 'package.json'), JSON.stringify({ name: 'standalone-acceptance', private: true, type: 'module' }))
  await run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...packed], { cwd: directory, env })
  await writeFile(join(directory, 'consumer.mts'), `
    import { openTylinaWorkspace } from 'tylina-sdk/local'
    import type { TylinaCommandConnection } from 'tylina-sdk/commands'
    const project: TylinaCommandConnection = await openTylinaWorkspace({ workspace: '.', timeoutMs: 5000 })
    const state = await project.query<{ mainFile: string | null }>('workspace.info')
    await project.close()
  `)
  await run(process.execPath, [require.resolve('typescript/bin/tsc'), '--noEmit', '--strict', '--skipLibCheck',
    '--module', 'NodeNext', '--moduleResolution', 'NodeNext', '--target', 'ES2022', 'consumer.mts'], { cwd: directory, env })
  const cli = join(directory, 'node_modules/tylina-sdk/dist/cli.js')
  const project = join(directory, 'project')
  await mkdir(project)
  await writeFile(join(project, 'main.typ'), '= Standalone MCP\n\nOriginal text.')
  const invoke = async (command, args = {}) => {
    const { stdout } = await run(process.execPath, [cli, command, '--workspace', project, '--main', 'main.typ', '--args', JSON.stringify(args)],
      { cwd: directory, env, timeout: 30_000, maxBuffer: 2 * 1024 * 1024 })
    return JSON.parse(stdout)
  }
  const help = await invoke('help')
  assert.ok(help.structuredContent.commands.some(({ command }) => command === 'document.export'))
  await mkdir(join(project, 'many'))
  for (let offset = 0; offset < 4200; offset += 100) {
    await Promise.all(Array.from({ length: 100 }, (_, index) => writeFile(join(project, 'many', `${offset + index}.txt`), '')))
  }
  const firstPage = (await invoke('file.list', { directory: 'many', limit: 8 })).structuredContent
  assert.equal(firstPage.files.length, 8)
  assert.equal(firstPage.total, null)
  assert.equal(typeof firstPage.nextCursor, 'string')
  // A new CLI process can continue the directory without a retained server or directory handle.
  const secondPage = (await invoke('file.list', { directory: 'many', limit: 8, cursor: firstPage.nextCursor })).structuredContent
  assert.equal(new Set([...firstPage.files, ...secondPage.files].map(({ file }) => file)).size, 16)
  const runtime = (await invoke('runtime.prepare')).structuredContent
  assert.equal(runtime.status, 'ready', JSON.stringify(runtime))
  await run(runtime.uvExecutable, ['--version'], { cwd: project, env: { ...env, ...runtime.environment }, timeout: 10_000 })
  assert.equal((await invoke('document.validate')).structuredContent.valid, true)
  transport = new StdioClientTransport({ command: process.execPath,
    args: [cli, 'mcp', '--workspace', project, '--main', 'main.typ'], cwd: directory, env, stderr: 'pipe' })
  let errors = ''
  transport.stderr.on('data', (chunk) => { errors += chunk })
  client = new Client({ name: 'standalone-sdk-acceptance', version: 'test' })
  await client.connect(transport)
  assert.match(client.getInstructions(), /standalone disk workspace/)
  assert.deepEqual((await client.listTools()).tools.map(({ name }) => name), ['tylina'])
  const call = async (command, args = {}) => {
    const result = await client.callTool({ name: 'tylina', arguments: { command, args } })
    assert.notEqual(result.isError, true, JSON.stringify(result))
    return result
  }
  const { text, sha256 } = (await call('file.read', { file: 'main.typ' })).structuredContent
  await call('file.edit', { file: 'main.typ', expectedSha256: sha256,
    edits: [{ start: text.indexOf('Original'), end: text.length, text: 'Edited by an external Agent connection.' }] })
  assert.equal((await call('document.validate')).structuredContent.valid, true)
  assert.ok((await call('render.page', { page: 1, ppi: 72 })).content.some((item) => item.type === 'image'))
  const exported = await call('document.export', { format: 'pdf', destination: 'exports/result.pdf' })
  assert.deepEqual(exported.structuredContent.paths, ['exports/result.pdf'])
  assert.equal((await readFile(join(project, 'exports/result.pdf'))).subarray(0, 5).toString(), '%PDF-')
  assert.match(await readFile(join(project, 'main.typ'), 'utf8'), /Edited by an external Agent/)
  const listed = (await call('template.list', { query: 'charged-ieee' })).structuredContent
  assert.equal(listed.templates.length, 1)
  const spec = listed.templates[0].spec
  const inspected = await call('template.inspect', { spec, include: ['entrypoint', 'files'] })
  assert.equal(inspected.structuredContent.available, true)
  const created = (await call('template.create', { spec, destination: 'paper' })).structuredContent
  assert.equal(created.available, true)
  assert.equal((await call('workspace.info')).structuredContent.mainFile, 'main.typ')
  await call('document.setMain', { file: created.entrypoint })
  assert.equal((await call('document.validate')).structuredContent.valid, true)
  const paper = (await call('document.export', { format: 'pdf', destination: 'exports/paper.pdf' })).structuredContent
  assert.equal((await readFile(join(project, paper.paths[0]))).subarray(0, 5).toString(), '%PDF-')
  await client.close(); client = null
  assert.equal(errors, '')
  console.log('PASS: isolated npm tarballs, CLI/stdio, precise edits, native validation, images, official template discovery/creation and PDF export')
} finally {
  await client?.close(); await transport?.close()
  await rm(directory, { recursive: true, force: true })
}
