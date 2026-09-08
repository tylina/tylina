import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { join } from 'node:path'

/** Real model execution, isolated from user configuration, with bounded logs and process cleanup. */
export async function runExternalCodex({ directory, project, env, mcp, prompt }) {
  const toml = `{ ${Object.entries(mcp).map(([key, value]) => `${key} = ${JSON.stringify(value)}`).join(', ')} }`
  const child = spawn('codex', ['exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check',
    '--sandbox', 'workspace-write', '-C', project, '--json', '-c', 'approval_policy="never"',
    '-c', `mcp_servers.tylina=${toml}`, '-o', join(directory, 'answer.md'), '-'],
  { cwd: project, env, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
  let bytesOut = 0, bytesError = 0, timedOut = false, killTimeout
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
  child.stdout.on('data', (bytes) => { bytesOut += bytes.length; eventLog.write(bytes); if (bytesOut > 32 * 1024 * 1024) terminate() })
  child.stderr.on('data', (bytes) => { bytesError += bytes.length; errorLog.write(bytes); if (bytesError > 1024 * 1024) terminate() })
  child.stdin.on('error', terminate)
  child.stdin.end(prompt)
  let code
  try { code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) }) }
  finally {
    clearTimeout(timeout); clearTimeout(killTimeout)
    await Promise.all([eventLog, errorLog].map((stream) => new Promise((resolve) => stream.end(resolve))))
  }
  assert.equal(timedOut, false, 'External Agent exceeded ten minutes')
  assert.equal(code, 0, `External Agent failed; inspect ${join(directory, 'stderr.log')}`)
}
