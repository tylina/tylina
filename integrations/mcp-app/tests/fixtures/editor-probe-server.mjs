// Test-only MCP endpoint for exactly one synthetic visual draft. Never handles
// a chosen filesystem workspace, user data, model inference, or writes.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/server'
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server'
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { createNativeEmbeddingRuntime } from 'tylina-sdk/node'
import { z } from 'zod'
import { allowedNotes, initialNote, proposeNote } from '../../experimental/research-note.mjs'

const URI = 'ui://tylina/synthetic-editor-probe.html'
const runtimeName = process.platform === 'win32' && process.arch === 'x64'
  ? '@orangex4/tylina-native-win32-x64' : `tylina-native-${process.platform}-${process.arch}`
const root = dirname(createRequire(import.meta.url).resolve(runtimeName + '/package.json'))
const ext = process.platform === 'win32' ? '.exe' : ''
const runtime = createNativeEmbeddingRuntime({
  sidecar: { command: join(root, 'runtime', 'tylina-tinymist' + ext), args: ['--serve'] },
  languageServer: { command: join(root, 'runtime', 'tinymist' + ext), args: ['lsp'] }
})
const html = await readFile(new URL('../../dist/editor-probe.html', import.meta.url), 'utf8')
const allowedQueries = new Set([
  'compileToIncrementalSvgFrame', 'documentPrefixRange',
  'documentTargetForHit', 'sourceOffsetToRenderedPositions',
  'documentTargetForSourceOffset', 'inspectLink',
  'sourceRangeToRenderedSelectionBoxes', 'sourceRangesToRenderedSelectionBoxGroups'
])
let currentRoot
let active = 0
const life = new AbortController()
const stop = () => life.abort()
process.once('SIGINT', stop); process.once('SIGTERM', stop); process.stdin.once('end', stop)
const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
const failed = { isError: true, content: [{ type: 'text', text: 'Synthetic probe rejected an unsupported operation' }] }
const factory = () => {
  const server = new McpServer({ name: 'tylina-editor-probe-test', version: '0.0.0' })
  registerAppResource(server, 'Synthetic visual draft', URI, { mimeType: RESOURCE_MIME_TYPE },
    async () => ({ contents: [{ uri: URI, mimeType: RESOURCE_MIME_TYPE, text: html,
      _meta: { ui: { csp: { connectDomains: [], resourceDomains: [], frameDomains: [] } } } }] }))
  registerAppTool(server, 'tylina_open_synthetic_draft', {
    description: 'Open a fixed synthetic test draft', inputSchema: z.object({
      source: z.literal(initialNote).optional()
    }).strict(),
    annotations, _meta: { ui: { resourceUri: URI, visibility: ['model'] } }
  }, async ({ source }) => ({ content: [], structuredContent: source === undefined
    ? { fixture: 'synthetic' } : { fixture: 'research-note', source } }))
  registerAppTool(server, 'tylina_test_note_revision', {
    description: 'Simulate a deterministic host revision proposal for the fixed research note',
    inputSchema: z.object({ source: z.string().max(2048), expectedRevision: z.string().regex(/^draft-[0-9]+$/) }).strict(),
    annotations, _meta: { ui: { resourceUri: URI, visibility: ['app'] } }
  }, async ({ source, expectedRevision }) => {
    const revised = proposeNote(source)
    return revised === null ? failed : { content: [], structuredContent: { expectedRevision, source: revised } }
  })
  registerAppTool(server, 'tylina_test_draft_runtime', {
    description: 'Synthetic test draft render and visual mapping', annotations,
    inputSchema: z.object({ payload: z.json() }).strict(),
    _meta: { ui: { resourceUri: URI, visibility: ['app'] } }
  }, async ({ payload }, context) => {
    if (active >= 8) return failed
    active++
    try {
      assert.ok(Buffer.byteLength(JSON.stringify(payload)) <= 16 * 1024)
      assert.ok(['compiler', 'commands'].includes(payload.channel))
      const { workspace, query } = payload.payload
      assert.match(workspace.rootPath, /^\/workspaces\/[a-f0-9-]{36}$/)
      assert.equal(workspace.rootPath, currentRoot ??= workspace.rootPath)
      const mainFilePath = currentRoot + '/main.typ'
      assert.equal(workspace.mainFilePath, mainFilePath)
      assert.equal(workspace.allowWorkspaceDisk, false)
      assert.deepEqual(workspace.resources, [])
      assert.equal(workspace.files.length, 1)
      assert.equal(workspace.files[0].path, mainFilePath)
      // Only the fixed plain-text fixture with the test's exact visual and
      // source edits, or exact research note variants, can reach the native engine.
      // The citation is inert Typst link text; no imports or arbitrary Typst source.
      const contents = workspace.files[0].contents
      assert.ok(contents === 'Packaged Tylina document.' ||
        contents.length === 'Packaged Tylina document.'.length + ' Visual'.length &&
        contents.replace(' Visual', '') === 'Packaged Tylina document.' ||
        contents === 'Packaged Tylina source draft.' ||
        contents === 'Packaged Tylina source café.' || allowedNotes.includes(contents))
      assert.ok(Number.isSafeInteger(workspace.sourceRevision) && workspace.sourceRevision >= 0)
      assert.ok(allowedQueries.has(query.kind))
      if (query.filePath !== undefined) assert.equal(query.filePath, mainFilePath)
      if (query.allowedFilePaths !== undefined) assert.deepEqual(query.allowedFilePaths, [mainFilePath])
      if (query.ranges !== undefined) for (const range of query.ranges) assert.equal(range.filePath, mainFilePath)
      if (query.documentTargetProbe !== undefined) assert.equal(query.documentTargetProbe.filePath, mainFilePath)
      const signal = AbortSignal.any([life.signal, context.mcpReq.signal])
      signal.throwIfAborted()
      // Construct the exact virtual workspace instead of admitting optional
      // disk access, resources, package settings or other workspace fields.
      const result = await runtime.request({ channel: payload.channel, payload: {
        workspace: { rootPath: currentRoot, mainFilePath, allowWorkspaceDisk: false,
          sourceRevision: workspace.sourceRevision, files: [{ path: mainFilePath, contents }], resources: [] },
        query
      } }, signal)
      return { content: [], structuredContent: { value: result ?? null } }
    } catch { return failed } finally { active-- }
  })
  return server
}
const closed = new Promise(resolve => life.signal.addEventListener('abort', resolve, { once: true }))
const handle = serveStdio(factory, { transport: new StdioServerTransport(process.stdin, process.stdout,
  { maxBufferSize: 64 * 1024 }), maxSubscriptions: 0, onerror: stop })
try { if (process.stdin.readableEnded || process.stdin.destroyed) stop(); if (!life.signal.aborted) await closed }
finally { await handle.close(); runtime.dispose() }
