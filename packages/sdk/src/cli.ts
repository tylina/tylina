import { parseArgs } from 'node:util'
import { connectTylinaCommands, connectTylinaFromConfigFile } from './entries/commands'
import { serveTylinaStdio } from './stdio'
import { openTylinaWorkspace } from './entries/local'

const help = `Tylina — shared document commands for scripts and Agents

Usage: tylina <command> [--args '{"key":"value"}']
       echo '{"key":"value"}' | tylina <command> --stdin
       tylina mcp                  Start an MCP stdio bridge to that same editor
       tylina <command> --workspace /path/to/project --main main.typ
       tylina mcp --workspace /path/to/project --main main.typ
       tylina <command> --connection /path/to/mcp.json
       tylina mcp --connection /path/to/mcp.json

Commands: help, editor.state, workspace.info, render.page,
          document.validate, document.eval, document.import, document.export,
          package.list, image.search, image.import, template.list, skill.list, ...
Use tylina help --args '{"command":"document.export"}' for an exact schema.

Set TYLINA_MCP_URL to the live editor's MCP URL and TYLINA_MCP_TOKEN to its
access token. Credentials are never accepted as positional arguments.
Alternatively, --connection reads only mcpServers.tylina from an explicitly chosen JSON file.
It supports HTTP and stdio, including a copied editor connection. A stdio entry runs its executable.
Output is a JSON tool receipt, preserving structured data and image content.
Exit codes: 0 success, 1 failed command, 2 invalid input, 130 cancelled.
Without --workspace, the endpoint owns the workspace and rendering.
With --workspace, commands use disk files and an installed native runtime, without opening a window.
Use --main for document commands. Main selection in MCP lasts for that process only.
`

async function run() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    help: { type: 'boolean', short: 'h' }, args: { type: 'string' }, stdin: { type: 'boolean' },
    workspace: { type: 'string' }, main: { type: 'string' }, connection: { type: 'string' }
  } })
  if (values.help || positionals.length === 0) { process.stdout.write(help); return }
  if (positionals.length !== 1) throw new Error('Supply one command; use --help for usage')
  if (values.stdin && values.args !== undefined) throw new Error('Choose --stdin or --args')
  const mcp = positionals[0] === 'mcp'
  if (mcp && (values.stdin || values.args !== undefined)) throw new Error('MCP owns stdin; command arguments are sent by the MCP client')
  let json = values.args ?? ''
  if (values.stdin) {
    const parts: Buffer[] = []
    let bytes = 0
    for await (const part of process.stdin) {
      bytes += part.length
      if (bytes > 512 * 1024) throw new Error('Command input exceeds 512 KiB')
      parts.push(Buffer.from(part))
    }
    json = Buffer.concat(parts).toString('utf8')
  }
  if (Buffer.byteLength(json) > 512 * 1024) throw new Error('Command input exceeds 512 KiB')
  const args: unknown = json.trim() ? JSON.parse(json) : {}
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Command args must be a JSON object')
  const url = process.env.TYLINA_MCP_URL
  if ([values.workspace, url, values.connection].filter((value) => value !== undefined).length !== 1) {
    throw new Error('Choose one of --workspace, --connection or TYLINA_MCP_URL')
  }
  if (values.main !== undefined && !values.workspace) throw new Error('--main requires --workspace')
  const token = process.env.TYLINA_MCP_TOKEN
  const abort = new AbortController()
  const stop = () => abort.abort(new Error('Cancelled'))
  process.on('SIGINT', stop); process.on('SIGTERM', stop)
  try {
    const commands = values.workspace
      ? await openTylinaWorkspace({ workspace: values.workspace, mainFile: values.main, signal: abort.signal })
      : values.connection ? await connectTylinaFromConfigFile(values.connection, { signal: abort.signal })
      : await connectTylinaCommands({ url: url!, headers: token ? { Authorization: `Bearer ${token}` } : undefined, signal: abort.signal })
    try {
      if (mcp) { await serveTylinaStdio(commands, abort); return }
      const result = await commands.execute(positionals[0]!, args as Record<string, unknown>, { signal: abort.signal })
      process.stdout.write(JSON.stringify(result) + '\n')
      if (result.isError) process.exitCode = 1
    } finally { await commands.close() }
  } catch (error) {
    process.exitCode = abort.signal.aborted ? 130 : 1
    // Protocol messages may contain reflected headers/URLs. Do not echo them on an untrusted endpoint failure.
    process.stderr.write(abort.signal.aborted ? 'Tylina command cancelled.\n' : values.workspace
      ? 'Tylina command failed. Check the workspace, main file, installed native runtime and command arguments.\n'
      : 'Tylina command failed. Check the editor connection and command arguments.\n')
  } finally { process.off('SIGINT', stop); process.off('SIGTERM', stop) }
}

void run().catch(() => { process.exitCode = 2; process.stderr.write('Invalid Tylina command input or connection configuration. Run tylina --help.\n') })
