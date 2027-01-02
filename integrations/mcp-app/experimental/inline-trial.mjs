// Opt-in single-file trial: Codex starts this MCP process directly. No Tylina Desktop.
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { prepareEditorPilot } from './editor-pilot-server.mjs'

const LIMIT = 24 * 1024
const [dir, ...rest] = process.argv.slice(2)
if (!dir || rest.length) throw Error('Pass only the disposable trial document directory.')
const root = await realpath(dir)
const guard = await lstat(root)
if (!guard.isDirectory() || (process.platform !== 'win32' && (guard.mode & 0o077)))
  throw Error('Use a private directory containing only the disposable trial document.')
const file = join(root, 'main.typ')
const marker = join(root, '.tylina-inline-trial')
const owner = await open(marker, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
try {
  const stat = await owner.stat()
  const signature = 'Tylina inline trial v1\n'
  if (!stat.isFile() || stat.size !== signature.length || (await owner.readFile('utf8')) !== signature)
    throw Error('Only an explicitly marked trial directory is supported.')
} finally { await owner.close() }

async function read() {
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const s = await handle.stat()
    if (!s.isFile() || s.nlink !== 1 || s.size > LIMIT) throw Error('Invalid trial document.')
    const buf = Buffer.alloc(LIMIT + 1)
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0)
    if (bytesRead > LIMIT || bytesRead !== s.size) throw Error('Trial document changed during read.')
    const data = buf.subarray(0, bytesRead)
    return { file: 'main.typ', source: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data),
      expectedVersion: createHash('sha256').update(data).digest('hex'), expectedSourceRevision: 0 }
  } finally { await handle.close() }
}
const life = new AbortController()
const stop = () => life.abort()
process.once('SIGINT', stop); process.once('SIGTERM', stop); process.stdin.once('end', stop); process.stdin.once('close', stop)
let queue = Promise.resolve()
const serial = work => {
  const next = queue.then(work)
  queue = next.catch(() => {})
  return next
}
const save = ({ expectedVersion, source }, signal) => serial(async () => {
  signal.throwIfAborted()
  const before = await read()
  if (before.expectedVersion !== expectedVersion) return { state: 'changed' }
  // Preserve the fixture's newline convention if the editing view normalized it.
  const nextSource = /\r\n/.test(before.source) && !/(?<!\r)\n/.test(before.source)
    ? source.replace(/\r?\n/g, '\r\n') : source
  if (Buffer.byteLength(nextSource) > LIMIT) return { state: 'failed' }
  if (nextSource === before.source) return { state: 'saved', version: before.expectedVersion }
  const staged = join(root, '.tylina-stage-' + randomUUID())
  try {
    await writeFile(staged, nextSource, { flag: 'wx', mode: 0o600 })
    if ((await read()).expectedVersion !== expectedVersion) return { state: 'changed' }
    signal.throwIfAborted()
    await rename(staged, file)
    return { state: 'saved', version: createHash('sha256').update(nextSource).digest('hex') }
  } finally { await rm(staged, { force: true }) }
})
await read()
const register = await prepareEditorPilot(null, null, 'main.typ', life, { read, save })
const factory = () => {
  const server = new McpServer({ name: 'tylina-inline-trial', version: '0.1.0' }, {
    instructions: 'To edit the disposable Typst trial document visually, open tylina_open_editor_pilot. Have the user review and save inside the view. Do not edit files independently.'
  })
  register(server)
  return server
}
const closed = new Promise(resolve => life.signal.addEventListener('abort', resolve, { once: true }))
const handle = serveStdio(factory, { transport: new StdioServerTransport(process.stdin, process.stdout,
  { maxBufferSize: 576 * 1024 }), maxSubscriptions: 0, onerror: stop })
try { if (!life.signal.aborted) await closed } finally { await handle.close(); await queue }
