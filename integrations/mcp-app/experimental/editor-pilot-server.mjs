import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server'
import { z } from 'zod'

const queries = new Set(['compileToIncrementalSvgFrame', 'documentPrefixRange', 'documentTargetForHit',
  'sourceOffsetToRenderedPositions', 'documentTargetForSourceOffset', 'inspectLink',
  'sourceRangeToRenderedSelectionBoxes', 'sourceRangesToRenderedSelectionBoxGroups'])
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const fail = text => ({ isError: true, content: [{ type: 'text', text }] })
const LIMIT = 24 * 1024

export async function prepareEditorPilot(commands, endpoint, file, lifetime, inline) {
  if (typeof file !== 'string' || file.length > 256 || !file.toLowerCase().endsWith('.typ') ||
    /[\\:\x00-\x1f]/.test(file) || !file.split('/').every(p => p && p !== '.' && p !== '..'))
    throw Error('The editor pilot needs one explicitly selected relative .typ file')
  const advertised = endpoint?.tool.inputSchema?.properties?.command?.enum
  if (!inline && (!Array.isArray(advertised) || !['review.source', 'review.propose', 'review.status'].every(c => advertised.includes(c))))
    throw Error('Connect to a review-capable Tylina Desktop build for the editor pilot')
  const html = await readFile(new URL('../dist/editor-probe.html', import.meta.url), 'utf8')
  if (Buffer.byteLength(html) >= 7.5 * 1024 * 1024) throw Error('The editor resource is too large')
  const uri = `ui://tylina/connected-editor-pilot-v1-${createHash('sha256').update(html).digest('hex')}.html`
  let worker, requestId = 0, active = 0
  const requests = new Map()
  const stopWorker = () => {
    const current = worker
    worker = undefined
    if (current) void current.terminate()
    for (const pending of requests.values()) pending.reject(Error('Compiler stopped'))
    requests.clear()
  }
  lifetime.signal.addEventListener('abort', stopWorker, { once: true })

  function compile(channel, payload, signal) {
    signal.throwIfAborted()
    if (!worker) {
      const current = new Worker(new URL('./editor-pilot-worker.mjs', import.meta.url), {
        resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 32 }
      })
      worker = current
      current.on('error', () => { if (worker === current) stopWorker() })
      current.on('exit', () => { if (worker === current) stopWorker() })
      current.on('message', ({ id, value, failed }) => {
        const pending = requests.get(id)
        if (failed) pending?.reject(Error('Compiler could not render this draft'))
        else pending?.resolve(value)
      })
    }
    return new Promise((resolve, reject) => {
      const id = ++requestId
      const abort = () => stopWorker()
      const timeout = setTimeout(stopWorker, 12_000)
      const clear = () => {
        requests.delete(id)
        clearTimeout(timeout)
        signal.removeEventListener('abort', abort)
      }
      signal.addEventListener('abort', abort, { once: true })
      requests.set(id, { resolve(value) { clear(); resolve(value) }, reject(error) { clear(); reject(error) } })
      try { worker.postMessage({ channel, payload, id }) } catch (error) { clear(); reject(error) }
    })
  }

  return server => {
    let owner, virtualRoot, proposalId, queuing = false, attempted = false
    const meta = visibility => ({ ui: { resourceUri: uri, visibility } })
    const signalFor = context => AbortSignal.any([context.mcpReq.signal, lifetime.signal])
    registerAppResource(server, 'Tylina visual editor pilot', uri, { mimeType: RESOURCE_MIME_TYPE },
      async () => ({ contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: html,
        _meta: { ui: { csp: { connectDomains: [], resourceDomains: [], frameDomains: [] } } } }] }))
    registerAppTool(server, 'tylina_open_editor_pilot', {
      description: inline ? 'Open Tylina’s visual and source editor for the disposable Typst document. Edit, review and save inside this App.' : 'Open the real Tylina visual and source editor for the explicitly selected one-file pilot. A saved edit needs confirmation in Tylina Desktop.',
      inputSchema: z.object({}).strict(), annotations: readOnly, _meta: meta(['model'])
    }, () => ({ content: [], structuredContent: { fixture: inline ? 'inline-pilot' : 'connected-pilot' } }))
    registerAppTool(server, 'tylina_editor_pilot_source', {
      description: 'Hydrate the one-file editor pilot.', inputSchema: z.object({}).strict(),
      annotations: readOnly, _meta: meta(['app'])
    }, async (_, context) => {
      try {
        const signal = signalFor(context)
        signal.throwIfAborted()
        const initial = inline ? await inline.read() : await commands.query('review.source', { file }, { signal })
        if (initial.file !== file || typeof initial.source !== 'string' || Buffer.byteLength(initial.source) > LIMIT ||
          !/^[a-f0-9]{64}$/.test(initial.expectedVersion) || !Number.isSafeInteger(initial.expectedSourceRevision) ||
          initial.expectedSourceRevision < 0) throw Error('Invalid source')
        // Keep this baseline immutable for the mounted pilot. Reopen the connection to pick up a new baseline.
        if (owner && (owner.expectedSourceRevision !== initial.expectedSourceRevision || owner.expectedVersion !== initial.expectedVersion))
          return fail('The connected document changed. Reopen the pilot before editing.')
        owner ??= { file, source: initial.source, expectedVersion: initial.expectedVersion,
          expectedSourceRevision: initial.expectedSourceRevision }
        return { content: [], _meta: { editorFixture: { source: owner.source, label: file, maxBytes: LIMIT, ...(inline ? { version: owner.expectedVersion } : {}) } } }
      } catch { return fail('This file is unavailable or too large for the single-file editor pilot.') }
    })
    if (inline) {
      registerAppTool(server, 'tylina_inline_save', {
        description: 'Save the explicitly reviewed version of the one disposable Typst document.',
        inputSchema: z.object({ expectedVersion: z.string().regex(/^[a-f0-9]{64}$/), source: z.string().max(LIMIT) }).strict(),
        annotations: { ...readOnly, readOnlyHint: false, idempotentHint: false }, _meta: meta(['app'])
      }, async (input, context) => {
        if (!owner || queuing || input.expectedVersion !== owner.expectedVersion || Buffer.byteLength(input.source) > LIMIT)
          return fail('Unknown baseline. The write was not attempted.')
        queuing = true
        try {
          const receipt = await inline.save(input, signalFor(context))
          if (receipt.state === 'saved') owner = { ...owner, source: input.source, expectedVersion: receipt.version }
          return { content: [], structuredContent: receipt }
        } catch { return fail('Save outcome unknown. Do not automatically retry.') }
        finally { queuing = false }
      })
    } else {
      registerAppTool(server, 'tylina_editor_pilot_propose', {
        description: 'Queue one explicit proposal in Tylina Desktop; does not save.',
        inputSchema: z.object({ source: z.string().max(LIMIT) }).strict(),
        annotations: { ...readOnly, readOnlyHint: false, idempotentHint: false }, _meta: meta(['app'])
      }, async ({ source }, context) => {
        if (!owner || queuing || attempted || source === owner.source || Buffer.byteLength(source) > LIMIT)
          return fail('No new review request is available from this pilot.')
        queuing = true
        try {
          // Mark attempted immediately before sending the mutation, even if its receipt is lost.
          attempted = true
          const receipt = await commands.query('review.propose', { ...owner, source }, { signal: signalFor(context) })
          if (receipt.state !== 'pending' || !z.uuid().safeParse(receipt.proposalId).success)
            throw Error('Invalid proposal receipt')
          proposalId = receipt.proposalId
          return { content: [], structuredContent: { proposalId, state: receipt.state } }
        } catch { return fail('Could not confirm the review request. Do not retry automatically.') }
        finally { queuing = false }
      })
      registerAppTool(server, 'tylina_editor_pilot_status', {
        description: 'Read the outcome of this editor’s own review request; never writes or retries.',
        inputSchema: z.object({ proposalId: z.uuid() }).strict(), annotations: readOnly, _meta: meta(['app'])
      }, async ({ proposalId: id }, context) => {
        if (id !== proposalId) return fail('Review status is unavailable.')
        try {
          const { status } = await commands.query('review.status', { proposalId: id }, { signal: signalFor(context) })
          const state = status?.state
          if (state === 'applied' && typeof status.saved === 'boolean')
            return { content: [], structuredContent: { state, saved: status.saved } }
          if (['pending', 'applying', 'declined', 'expired', 'failed'].includes(state))
            return { content: [], structuredContent: { state } }
        } catch { /* A disconnect or missed receipt is not proof of failure. */ }
        return { content: [], structuredContent: { state: 'unknown' } }
      })
    }
    registerAppTool(server, 'tylina_editor_pilot_runtime', {
      description: 'Render and map a single in-memory Typst document. No packages or filesystem.',
      inputSchema: z.object({ payload: z.json() }).strict(),
      annotations: readOnly, _meta: meta(['app'])
    }, async ({ payload }, context) => {
      if (!owner || active >= 4 || Buffer.byteLength(JSON.stringify(payload)) > 64 * 1024)
        return fail('The single-file compiler is unavailable.')
      active++
      try {
        const { channel, payload: { workspace, query } } = payload
        const root = workspace.rootPath
        if (!['compiler', 'commands'].includes(channel) || !/^\/workspaces\/[a-f0-9-]{36}$/.test(root) ||
          (virtualRoot && root !== virtualRoot) || !queries.has(query.kind) || workspace.allowWorkspaceDisk ||
          !Number.isSafeInteger(workspace.sourceRevision) || workspace.sourceRevision < 0 ||
          workspace.files.length !== 1 || workspace.resources.length !== 0) throw Error('Unsupported compiler request')
        virtualRoot ??= root
        const mainFilePath = root + '/main.typ'
        const [input] = workspace.files
        if (workspace.mainFilePath !== mainFilePath || input.path !== mainFilePath || typeof input.contents !== 'string' ||
          Buffer.byteLength(input.contents) > LIMIT || JSON.stringify(query).length > 8192) throw Error('Unsupported source')
        const value = await compile(channel, { workspace: {
          rootPath: root, mainFilePath, allowWorkspaceDisk: false, sourceRevision: workspace.sourceRevision,
          files: [{ path: mainFilePath, contents: input.contents }], resources: []
        }, query }, signalFor(context))
        return { content: [], _meta: { editorRuntime: { value } } }
      } catch { return fail('The single-file compiler could not process this request.') }
      finally { active-- }
    })
  }
}
