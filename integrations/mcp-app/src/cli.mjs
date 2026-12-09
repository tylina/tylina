#!/usr/bin/env node
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { openTylinaWorkspace } from 'tylina-sdk/local'
import { connectTylinaFromConfigFile } from 'tylina-sdk/commands'
import { createServerFactory } from './server.mjs'

const help = 'Usage: tylina-mcp --workspace /path/to/project --main main.typ\n       tylina-mcp --connection /path/to/mcp.json\n'
const lifetime = new AbortController()
const stop = () => lifetime.abort(new Error('Connection closed'))
function installedRuntime() {
  const name = process.platform === 'win32' && process.arch === 'x64'
    ? '@orangex4/tylina-native-win32-x64' : `tylina-native-${process.platform}-${process.arch}`
  const root = dirname(createRequire(import.meta.url).resolve(`${name}/package.json`))
  const ext = process.platform === 'win32' ? '.exe' : ''
  return { sidecar: { command: join(root, 'runtime', `tylina-tinymist${ext}`), args: ['--serve'] },
    lsp: { command: join(root, 'runtime', `tinymist${ext}`), args: ['lsp'] } }
}

async function main() {
  const { values } = parseArgs({ options: {
    help: { type: 'boolean', short: 'h' }, workspace: { type: 'string' },
    main: { type: 'string' }, connection: { type: 'string' }
  } })
  if (values.help) { process.stdout.write(help); return }
  if (Boolean(values.workspace) === Boolean(values.connection) || (values.main && !values.workspace)) {
    process.stderr.write(help); process.exitCode = 2; return
  }
  const html = await readFile(new URL('../dist/view.html', import.meta.url), 'utf8')
  process.once('SIGINT', stop); process.once('SIGTERM', stop)
  process.stdin.once('end', stop); process.stdin.once('close', stop)
  let commands, handle
  try {
    commands = values.workspace
      ? await openTylinaWorkspace({ workspace: values.workspace, mainFile: values.main, runtime: installedRuntime(),
        signal: lifetime.signal })
      : await connectTylinaFromConfigFile(values.connection, { signal: lifetime.signal })
    const endpoint = await commands.describe()
    const closed = new Promise((resolve) => lifetime.signal.addEventListener('abort', resolve, { once: true }))
    handle = serveStdio(createServerFactory(commands, html, endpoint, lifetime), {
      transport: new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: 576 * 1024 }),
      maxSubscriptions: 0, onerror: () => { process.exitCode = 1; stop() }
    })
    if (process.stdin.readableEnded || process.stdin.destroyed || lifetime.signal.aborted) stop()
    if (!lifetime.signal.aborted) await closed
  } finally {
    stop()
    process.off('SIGINT', stop); process.off('SIGTERM', stop)
    process.stdin.off('end', stop); process.stdin.off('close', stop)
    await handle?.close()
    await commands?.close()
  }
}
main().catch(() => { process.exitCode = 1; process.stderr.write('Tylina MCP App failed. Check the build, installed runtime, and workspace or connection configuration.\n') })
