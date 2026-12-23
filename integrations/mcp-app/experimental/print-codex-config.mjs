import { lstat, realpath, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'

function tomlString(value) {
  // TOML and JSON basic strings share these escapes; escape DEL as well.
  return JSON.stringify(value).replace(/\x7f/g, '\\u007f')
}

async function main([grant, file, ...extra]) {
  if (!grant || !file || extra.length) {
    throw Error('Usage: node integrations/mcp-app/experimental/print-codex-config.mjs <exported-grant.json> <workspace-relative.typ>')
  }
  if (file.length > 256 || !file.toLowerCase().endsWith('.typ') || /[\\:\x00-\x1f]/.test(file) ||
    !file.split('/').every(part => part && part !== '.' && part !== '..')) {
    throw Error('Choose one workspace-relative .typ file in the connected Tylina workspace.')
  }

  const grantStat = await lstat(grant).catch(() => null)
  if (!grantStat?.isFile() || !basename(grant).toLowerCase().endsWith('.json')) {
    throw Error('Select the regular JSON file exported by Tylina’s Connect external Agent.')
  }
  if (process.platform !== 'win32' && (grantStat.mode & 0o077)) {
    throw Error('Export a new private connection file from Tylina; this file is not private.')
  }
  const resource = await stat(new URL('../dist/editor-probe.html', import.meta.url)).catch(() => null)
  if (!resource?.isFile() || resource.size === 0 || resource.size >= 7.5 * 1024 * 1024) {
    throw Error('Build the source editor pilot before configuring Codex (see EDITOR_PILOT.md).')
  }
  const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url))
  const args = [cli, '--connection', await realpath(grant), '--editor-pilot', file]
  process.stdout.write([
    '[mcp_servers.tylina]',
    'command = ' + tomlString(process.execPath),
    'args = [' + args.map(tomlString).join(', ') + ']',
    'startup_timeout_sec = 30',
    'tool_timeout_sec = 30',
    ''
  ].join('\n'))
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
