import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { cp, mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { verifyExternalAgentReport } from './external-agent-report-evidence.mjs'

// Explicit opt-in: this runs an authenticated model against disposable documents, never in CI by default.
if (process.env.TYLINA_REAL_EXTERNAL_AGENT !== '1') throw new Error('Set TYLINA_REAL_EXTERNAL_AGENT=1 to run the real Codex acceptance')
const root = fileURLToPath(new URL('../../../../', import.meta.url))
const directory = await realpath(await mkdtemp(join(tmpdir(), 'tylina-external-codex-')))
const run = promisify(execFile)
const env = { ...process.env }
delete env.TYLINA_MCP_URL; delete env.TYLINA_MCP_TOKEN
console.log(`External Agent evidence: ${directory}`)
const packed = []
for (const name of ['sdk', `native-${process.platform}-${process.arch}`]) {
  const { stdout } = await run('npm', ['pack', join(root, 'release/npm', name), '--pack-destination', directory, '--json', '--ignore-scripts'],
    { cwd: directory, env, timeout: 120_000 })
  packed.push(join(directory, JSON.parse(stdout)[0].filename))
}
await writeFile(join(directory, 'package.json'), JSON.stringify({ name: 'external-agent-acceptance', private: true, type: 'module' }))
await run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', ...packed], { cwd: directory, env, timeout: 120_000 })
// The optional resources are an exact staged package copy. No renderer/font dependencies are
// needed by this headless consumer; do not make this acceptance fetch the full browser font library.
const assets = join(directory, 'node_modules/tylina-web-assets')
await mkdir(assets)
await cp(join(root, 'release/npm/web-assets/package.json'), join(assets, 'package.json'))
await cp(join(root, 'release/npm/web-assets/skills'), join(assets, 'skills'), { recursive: true })
const project = join(directory, 'project')
await mkdir(join(project, '.agents/skills'), { recursive: true })
await cp(join(root, 'integrations/tylina-skill/skills/tylina'), join(project, '.agents/skills/tylina'), { recursive: true })
const source = `#set page(paper: "a4", margin: 24mm)
#set text(font: "Libertinus Serif", size: 11pt)
= Field study report

Our team done a field study. The results is below and we thinks it useful.

#table(columns: (1fr, 1fr), [Site], [Observations], [North], [42], [South], [31])

The North site have more observations. This suggest that follow-up surveys could be useful.
`
await writeFile(join(project, 'main.typ'), source)
await writeFile(join(project, 'preserve.txt'), 'Unrelated material must remain untouched.\n')
const cli = join(directory, 'node_modules/tylina-sdk/dist/cli.js')
const config = { command: process.execPath, args: [cli, 'mcp', '--workspace', project, '--main', 'main.typ'],
  required: true, startup_timeout_sec: 30, tool_timeout_sec: 120, default_tools_approval_mode: 'approve' }
const toml = `{ ${Object.entries(config).map(([key, value]) => `${key} = ${JSON.stringify(value)}`).join(', ')} }`
const tables = process.env.TYLINA_EXTERNAL_AGENT_TASK === 'tables'
const prompt = `Use $tylina to polish the existing report in main.typ. Correct the English while preserving the meaning,
both site names, and the exact observation counts. Keep a clean one-page layout. Check the rendered result,
then export exports/report.pdf, PNG pages into exports/png, and SVG pages into exports/svg.
${tables ? "Improve the table's typography using Tylina's packaged table-authoring guidance." : ''}
Work only in this project. Leave preserve.txt and the installed Skill unchanged. Use the connected Tylina
document tools for source changes, compilation and exports. Finish with the actual artifact paths and
what you verified; report any unavailable capability honestly.`
const child = spawn('codex', ['exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check',
  '--sandbox', 'workspace-write', '-C', project, '--json', '-c', 'approval_policy="never"',
  '-c', `mcp_servers.tylina=${toml}`, '-o', join(directory, 'answer.md'), '-'],
  { cwd: project, env, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
let output = '', errors = '', timedOut = false, killTimeout
const eventLog = createWriteStream(join(directory, 'events.jsonl'))
const errorLog = createWriteStream(join(directory, 'stderr.log'))
const terminate = () => {
  if (killTimeout || child.exitCode !== null || child.signalCode !== null) return
  try { process.platform === 'win32' ? child.kill('SIGTERM') : process.kill(-child.pid, 'SIGTERM') } catch {}
  killTimeout = setTimeout(() => {
    try { process.platform === 'win32' ? child.kill('SIGKILL') : process.kill(-child.pid, 'SIGKILL') } catch {}
  }, 5000)
}
const timeout = setTimeout(() => { timedOut = true; terminate() }, 600_000)
child.stdout.on('data', (bytes) => { output += bytes; eventLog.write(bytes); if (output.length > 32 * 1024 * 1024) terminate() })
child.stderr.on('data', (bytes) => { errors += bytes; errorLog.write(bytes); if (errors.length > 1024 * 1024) terminate() })
child.stdin.on('error', terminate)
child.stdin.end(prompt)
let code
try { code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) }) }
finally {
  clearTimeout(timeout)
  clearTimeout(killTimeout)
  await Promise.all([eventLog, errorLog].map((stream) => new Promise((resolve) => stream.end(resolve))))
}
assert.equal(timedOut, false, 'External Agent exceeded ten minutes')
assert.equal(code, 0, `External Agent failed; inspect ${join(directory, 'stderr.log')}`)
await verifyExternalAgentReport(directory, source, { requireTableSkill: tables })
console.log(`PASS: external Codex used the single Tylina gateway; evidence retained at ${directory}`)
