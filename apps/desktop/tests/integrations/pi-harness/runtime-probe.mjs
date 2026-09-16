import { fauxProvider } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/pi-agent-core'
import { createAgentSessionStorage } from '../../../../../packages/browser-host/src/agent/storage.ts'
import { openBrowserPiSession } from '../../../../../packages/browser-host/src/agent/pi/runtime.ts'
import { createModelHttp } from '../../../../../packages/browser-host/src/agent/http.ts'

/** Exercise the product runtime and byte store with real HTTP and real embedded document tools. */
export async function probeRuntime(resume = false, action = 'run') {
  const key = 'pi-runtime-acceptance', saved = localStorage.getItem(key)
  const identity = resume ? JSON.parse(saved) : { name: crypto.randomUUID(), id: crypto.randomUUID() }
  if (!identity) throw new Error('No runtime conversation to restore')
  const parent = createAgentSessionStorage(identity.name)
  if (!resume) {
    await parent.save({ version: 1, revision: 0, id: identity.id, rootPath: '/workspace', connectionId: crypto.randomUUID(),
      title: 'Product Pi runtime', model: 'fixture', updatedAt: Date.now(), outcome: { status: 'idle', error: null }, messages: [], journal: [] })
    localStorage.setItem(key, JSON.stringify(identity))
  }
  const sdk = '/app/tylina-embed.js'
  const { createTylinaEditor } = await import(sdk)
  const editor = await createTylinaEditor(document.querySelector('#editor'), {
    editorUrl: '/app/embed.html', locale: 'en', tools: true,
    workspace: resume ? JSON.parse(localStorage.getItem(`${key}-workspace`)) : {
      name: 'Product Pi runtime', mainFile: 'main.typ', files: { 'main.typ': '= Pi browser session\n\nOriginal document.' } },
    async onSave(workspace) { localStorage.setItem(`${key}-workspace`, JSON.stringify(workspace)) }
  })
  const definitions = await editor.listTools(), events = []
  let toolCalls = 0, chunkWrites = 0, validations = 0, cancelled = false, failureStatus
  const controller = new AbortController()
  const put = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (...args) {
    if (this.name === 'piChunks') chunkWrites++
    return put.apply(this, args)
  }
  let runtime
  try {
    const model = fauxProvider().getModel()
    runtime = await openBrowserPiSession({ storageName: identity.name, sessionId: identity.id, rootPath: '/workspace',
      createIfMissing: !resume, model, http: createModelHttp(),
      connection: { baseUrl: `${location.origin}/${action === 'failure' ? 'model-failure' : 'model'}`, apiKey: 'browser-probe-key' },
      request: { model: model.id, thinking: { type: 'enabled' }, reasoning_effort: 'max' },
      images: true, signal: controller.signal, systemPrompt: 'Edit and verify this Typst document using the available tools.',
      tools: { definitions: () => definitions, async call(name, input, options) {
        toolCalls++
        const result = await editor.callTool(name, input, options)
        if (action === 'cancel' && name === 'write') controller.abort()
        return result
      } }, emit: (event) => events.push(event), async verifyCompletion() {
        validations++
        const result = await editor.callTool('tylina', {
          command: 'document.validate',
          args: {}
        })
        return result.structuredContent.valid ? null : JSON.stringify(result.content)
      } })
    if (!resume) {
      await runtime.harness.setName('Product Pi runtime', BACKGROUND_CONTEXT)
      await runtime.lane.setThinkingLevel('max', BACKGROUND_CONTEXT)
    }
    if (!resume || action === 'continue') {
      try { await runtime.prompt('Edit, compile and render the first page.', crypto.randomUUID()) }
      catch (error) {
        if (action === 'cancel' && controller.signal.aborted) cancelled = true
        else if (action === 'failure' && error.status === 503) failureStatus = error.status
        else throw error
      }
    }
    const watch = await runtime.lane.watch(BACKGROUND_CONTEXT)
    const outcome = watch.snapshot.lastResult?.status
    watch.unsubscribe()
    return { source: (await editor.getWorkspace()).files['main.typ'],
      entries: await runtime.lane.findEntries(undefined, BACKGROUND_CONTEXT),
      name: await runtime.harness.getName(BACKGROUND_CONTEXT), effort: await runtime.lane.getThinkingLevel(BACKGROUND_CONTEXT),
      modelCalls: events.filter((event) => event.type === 'usage').length, toolCalls, chunkWrites, validations, cancelled, failureStatus, outcome,
      completed: events.filter((event) => event.type === 'tool' && event.status === 'completed').length }
  } finally {
    await runtime?.close()
    IDBObjectStore.prototype.put = put
    parent.dispose(); editor.dispose()
  }
}
