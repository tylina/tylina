import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { cp, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const run = promisify(execFile)
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-standalone-sdk-')))
const require = createRequire(join(root, 'apps/desktop/package.json'))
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
  const assets = join(directory, 'node_modules/tylina-web-assets')
  await mkdir(join(assets, 'web'), { recursive: true })
  await writeFile(join(assets, 'package.json'), JSON.stringify({ name: 'tylina-web-assets', version: '0.0.0' }))
  await cp(join(root, 'release/npm/web-assets/web/ocr'), join(assets, 'web/ocr'), { recursive: true })
  await cp(join(root, 'release/npm/web-assets/skills'), join(assets, 'skills'), { recursive: true })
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
  await writeFile(join(project, 'source.pdf'), createTextPdf('Standalone SDK imported this evidence.'))
  const { createCanvas } = createRequire(join(directory, 'package.json'))('@napi-rs/canvas')
  const canvas = createCanvas(1_400, 420), context = canvas.getContext('2d')
  context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#111'; context.font = 'bold 76px sans-serif'
  context.fillText('TYLINA SDK OCR TEST', 100, 245)
  await writeFile(join(project, 'scan.pdf'), createJpegPdf(canvas.toBuffer('image/jpeg'), canvas.width, canvas.height))
  const invoke = async (command, args = {}) => {
    const { stdout } = await run(process.execPath, [cli, command, '--workspace', project, '--main', 'main.typ', '--args', JSON.stringify(args)],
      { cwd: directory, env, timeout: 30_000, maxBuffer: 2 * 1024 * 1024 })
    return JSON.parse(stdout)
  }
  const help = await invoke('help')
  assert.ok(help.structuredContent.commands.some(({ command }) => command === 'document.export'))
  assert.ok(help.structuredContent.commands.some(({ command }) => command === 'document.import'))
  assert.ok(help.structuredContent.commands.every(({ command }) =>
    !command.startsWith('file.') && command !== 'runtime.prepare' && command !== 'skill.read'))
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
  const text = await readFile(join(project, 'main.typ'), 'utf8')
  await writeFile(join(project, 'main.typ'), text.replace('Original text.', 'Edited by an external Agent connection.'))
  const source = await readFile(join(project, 'source.pdf'))
  const sourceInspection = await call('document.import', { source: 'source.pdf',
    destination: 'source.md', expectedDestinationSha256: null })
  assert.equal(sourceInspection.structuredContent.status, 'source-hash-required')
  assert.equal(sourceInspection.structuredContent.sourceBytes, source.byteLength)
  const imported = await call('document.import', { source: 'source.pdf',
    expectedSourceSha256: sourceInspection.structuredContent.sourceSha256,
    destination: 'source.md', expectedDestinationSha256: null })
  assert.equal(imported.structuredContent.status, 'written')
  assert.match(await readFile(join(project, 'source.md'), 'utf8'), /Standalone SDK imported this evidence\./)
  const scan = await readFile(join(project, 'scan.pdf'))
  const recognized = await call('document.import', { source: 'scan.pdf', expectedSourceSha256: sha256(scan),
    destination: 'scan.md', expectedDestinationSha256: null,
    ocr: { languages: ['eng'], maxPages: 1, rasterPpi: 144 } })
  assert.equal(recognized.structuredContent.status, 'written', JSON.stringify(recognized.structuredContent))
  assert.match((await readFile(join(project, 'scan.md'), 'utf8')).replaceAll(/\s+/gu, ' '), /TYLINA SDK OCR TEST/i)
  assert.equal((await call('document.validate')).structuredContent.valid, true)
  assert.ok((await call('render.page', { page: 1, ppi: 72 })).content.some((item) => item.type === 'image'))
  const exported = await call('document.export', { format: 'pdf', destination: 'exports/result.pdf' })
  assert.deepEqual(exported.structuredContent.paths, ['exports/result.pdf'])
  assert.equal((await readFile(join(project, 'exports/result.pdf'))).subarray(0, 5).toString(), '%PDF-')
  assert.match(await readFile(join(project, 'main.typ'), 'utf8'), /Edited by an external Agent/)
  const listed = (await call('template.list', { query: 'charged-ieee' })).structuredContent
  assert.equal(listed.templates.length, 1)
  const spec = listed.templates[0].spec
  const templateInspection = await call('template.inspect', { spec, include: ['entrypoint', 'files'] })
  assert.equal(templateInspection.structuredContent.available, true)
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

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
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
