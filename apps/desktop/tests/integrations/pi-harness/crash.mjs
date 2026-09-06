import { AgentHarness, BACKGROUND_CONTEXT, JsonlSessionRepo } from '@earendil-works/pi-agent-core'
import { createModels, fauxProvider, fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai'
import { createPiFileSystem } from '../../../../../packages/browser-host/src/agent/pi/files.ts'
import { createAgentSessionStorage } from '../../../../../packages/browser-host/src/agent/storage.ts'

const context = BACKGROUND_CONTEXT
const key = 'pi-crash-acceptance'
const original = '= Durable Pi edit\n\nOriginal document.'
const edited = '= Durable Pi edit\n\nOne committed edit before the browser closed.'
let state

/** Stop after an actual canonical write, before Pi can persist its tool result. */
export async function openCrashProbe(resume = false) {
  const identity = resume ? JSON.parse(localStorage.getItem(key)) : { name: crypto.randomUUID(), id: crypto.randomUUID() }
  if (!identity) throw new Error('Missing durable crash probe identity')
  const parent = createAgentSessionStorage(identity.name)
  if (!resume) {
    await parent.save({ version: 1, revision: 0, id: identity.id, rootPath: '/workspace',
      connectionId: crypto.randomUUID(), title: 'Pi crash acceptance', model: 'fixture', updatedAt: Date.now(),
      outcome: { status: 'idle', error: null }, messages: [], journal: [] })
    localStorage.setItem(key, JSON.stringify(identity))
  }
  const fs = createPiFileSystem(identity.name, identity.id)
  let appends = 0, toolCalls = 0, ready = false, failure
  const storage = { ...fs, async appendFile(...args) { appends++; return fs.appendFile(...args) } }
  const repo = new JsonlSessionRepo({ fileSystem: storage, sessionsRoot: '/sessions' })
  const metadata = (await repo.list({ cwd: '/workspace' }, context))[0]
  const session = resume ? await repo.open(metadata, context) : await repo.create({ cwd: '/workspace' }, context)
  const workspaceKey = `${key}-workspace`
  const sdk = '/app/tylina-embed.js'
  const { createTylinaEditor } = await import(sdk)
  const editor = await createTylinaEditor(document.querySelector('#editor'), {
    editorUrl: '/app/embed.html', locale: 'en', tools: true,
    workspace: resume ? JSON.parse(localStorage.getItem(workspaceKey)) :
      { name: 'Pi crash acceptance', mainFile: 'main.typ', files: { 'main.typ': original } },
    async onSave(workspace) { localStorage.setItem(workspaceKey, JSON.stringify(workspace)) }
  })
  const faux = fauxProvider(), models = createModels(), receipts = {}
  models.setProvider(faux.provider)
  const definitions = await editor.listTools()
  const tools = definitions.map(({ name, description, inputSchema, annotations }) => ({
    name, label: annotations.title, description, parameters: inputSchema, replay: 'never', executionMode: 'sequential',
    async execute(_id, input, _update, _toolContext, _invocation, context) {
      toolCalls++
      const result = await editor.callTool(name, input, { signal: context.abortSignal })
      if (result.isError) throw new Error(JSON.stringify(result.content))
      receipts[name] = result
      if (!resume && name === 'tylina_write_file') {
        if (JSON.parse(localStorage.getItem(workspaceKey)).files['main.typ'] !== edited) {
          throw new Error('Canonical write was not saved before the crash boundary')
        }
        ready = true
        await new Promise(() => {})
      }
      return { content: result.content, details: result.structuredContent ?? {} }
    }
  }))
  const { harness, open } = await AgentHarness.create({ session, models, model: faux.getModel(),
    toolExecution: 'sequential', tools }, context)
  const lane = await harness.lane('main', context)
  state = { lane, harness, repo, fs, parent, editor, open, faux, edited,
    status: () => ({ ready, failure, modelCalls: faux.state.callCount, toolCalls, appends }),
    entries: () => lane.findEntries(undefined, context) }
  if (!resume) {
    const call = (name, input) => fauxAssistantMessage(fauxToolCall(name, input), { stopReason: 'toolUse' })
    faux.setResponses([
      call('tylina_read_file', { file: 'main.typ' }),
      () => call('tylina_write_file', { file: 'main.typ', contents: edited,
        expectedSha256: receipts.tylina_read_file.structuredContent.sha256 })
    ])
    void lane.prompt('Make one edit.', undefined, context).then(
      () => { failure = 'The suspended tool unexpectedly returned' }, (error) => { failure = String(error) })
  }
  return inspectCrashProbe()
}

export async function inspectCrashProbe() {
  const workspace = await state.editor.getWorkspace()
  return { ...state.status(), open: state.open, source: workspace.files['main.typ'],
    savedSource: JSON.parse(localStorage.getItem(`${key}-workspace`) ?? 'null')?.files['main.typ'],
    expected: state.edited, entries: await state.entries() }
}

export async function continueCrashProbe() {
  if (state.open.length !== 1) throw new Error('Expected one interrupted durable operation')
  state.faux.setResponses([fauxAssistantMessage('The interrupted edit is retained; inspect its current content before more changes.')])
  const result = await state.lane.drive({ operationId: state.open[0].operationId }, context)
  if (!result.ok) throw result.error
  return { result: result.value, ...await inspectCrashProbe() }
}

export async function closeCrashProbe() {
  await state.harness.close(context)
  await state.repo.close(context)
  await state.fs.cleanup(context)
  state.parent.dispose()
  state.editor.dispose()
}
