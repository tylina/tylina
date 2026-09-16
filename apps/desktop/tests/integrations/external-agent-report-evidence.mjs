import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { snapshotInstalledSkill } from './external-agent-skill-snapshot.mjs'

/** Check actual calls and independent native output, without trusting the Agent's final prose. */
export async function verifyExternalAgentReport(directory, expectedSource, { requireTableSkill = false } = {}) {
  const events = (await readFile(join(directory, 'events.jsonl'), 'utf8')).split('\n').filter(Boolean).map(JSON.parse)
  assert.ok(events.some((event) => event.type === 'turn.completed'), 'Agent did not complete its turn')
  const calls = events.filter((event) => event.type === 'item.completed' && event.item?.type === 'mcp_tool_call').map((event) => event.item)
  const successful = calls.filter((call) => call.tool === 'tylina' && call.status === 'completed' && call.result?.isError !== true)
  const commands = successful.map((call) => call.arguments?.command)
  if (requireTableSkill) {
    assert.ok(successful.some((call) => call.arguments?.command === 'skill.read' &&
      Object.values(call.arguments.args ?? {}).includes('typst-tables/SKILL.md')), 'Table-authoring Skill was not loaded')
  }
  for (const command of ['help', 'document.validate', 'document.export']) {
    assert.ok(commands.includes(command), `Missing successful Agent command: ${command}`)
  }
  assert.ok(!commands.some((command) => command?.startsWith('file.')),
    'Tylina must not duplicate the Agent host file tools')
  assert.ok(events.some((event) => event.type === 'item.completed' &&
    ['file_change', 'command_execution'].includes(event.item?.type)),
  'The Agent must use its own host to edit source')
  const render = successful.find((call) => ['render.page', 'render.overview'].includes(call.arguments?.command))
  assert.ok(render?.result?.content.some((item) => item.type === 'image'), 'The Agent received no rendered image')
  // Core instructions are injected during MCP initialization; a prose edit need not read another
  // domain Skill. A separate domain task must prove progressive resource discovery.
  const project = join(directory, 'project')
  const after = await readFile(join(project, 'main.typ'), 'utf8')
  if (expectedSource !== undefined) assert.notEqual(after, expectedSource)
  for (const value of ['North', 'South', '42', '31']) assert.ok(after.includes(value), `Lost source fact: ${value}`)
  assert.equal(await readFile(join(project, 'preserve.txt'), 'utf8'), 'Unrelated material must remain untouched.\n')
  assert.deepEqual(await snapshotInstalledSkill(join(project, '.agents/skills/tylina')),
    JSON.parse(await readFile(join(directory, 'skill-before.json'), 'utf8')),
    'The Agent must preserve every installed Skill file and directory, including resources it did not read')
  assert.equal((await readFile(join(project, 'exports/report.pdf'))).subarray(0, 5).toString(), '%PDF-')
  for (const format of ['pdf', 'png', 'svg']) {
    assert.ok(successful.some((call) => call.arguments?.command === 'document.export' && call.arguments.args.format === format),
      `No successful ${format} export through Tylina`)
    if (format === 'pdf') continue
    const files = await readdir(join(project, 'exports', format))
    assert.equal(files.length, 1, `Expected one exported ${format} page`)
    const bytes = await readFile(join(project, 'exports', format, files[0]))
    if (format === 'png') assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    else assert.match(bytes.toString('utf8'), /<svg\s/)
  }
  const run = promisify(execFile), env = { ...process.env }
  delete env.TYLINA_MCP_URL; delete env.TYLINA_MCP_TOKEN
  const invoke = async (command) => {
    const { stdout } = await run(process.execPath, [join(directory, 'node_modules/tylina-sdk/dist/cli.js'),
      command, '--workspace', project, '--main', 'main.typ'],
    { cwd: directory, env, timeout: 30_000, maxBuffer: 2 * 1024 * 1024 })
    const receipt = JSON.parse(stdout)
    assert.notEqual(receipt.isError, true)
    return receipt.structuredContent
  }
  assert.equal((await invoke('document.validate')).valid, true)
  assert.equal((await invoke('render.summary')).pageCount, 1)
  const summary = { commands, calls: calls.length, project, completedAt: new Date().toISOString() }
  await writeFile(join(directory, 'summary.json'), JSON.stringify(summary, null, 2))
  return summary
}
