import { AgentHarness, BACKGROUND_CONTEXT, JsonlSessionRepo } from '@earendil-works/pi-agent-core'
import { createModels, fauxProvider, fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai'
import { createProbeFileSystem } from './opfs.mjs'
export { openCrashProbe, inspectCrashProbe, continueCrashProbe, closeCrashProbe } from './crash.mjs'

const context = BACKGROUND_CONTEXT
const original = '= Pi browser session\n\nOriginal document.'
const edited = '= Pi browser session\n\nEdited through the real Tylina document tool.'

/** Real Pi persistence + real Tylina tools; only model responses are controlled fixtures. */
export async function probe(resume = false) {
  const { fs, faults } = await createProbeFileSystem()
  const saved = resume ? await fs.readTextFile('/workspace.json', context) : undefined
  if (saved && !saved.ok) throw saved.error
  const sdk = '/app/tylina-embed.js'
  const { createTylinaEditor } = await import(sdk)
  const editor = await createTylinaEditor(document.querySelector('#editor'), {
    editorUrl: '/app/embed.html', locale: 'en', tools: true,
    workspace: saved ? JSON.parse(saved.value) : { name: 'Pi browser probe', mainFile: 'main.typ', files: { 'main.typ': original } },
    async onSave(workspace) {
      const saved = await fs.writeFile('/workspace.json', JSON.stringify(workspace), context)
      if (!saved.ok) throw saved.error
    }
  })
  const repo = new JsonlSessionRepo({ fileSystem: fs, sessionsRoot: '/sessions' })
  const metadata = (await repo.list({ cwd: '/workspace' }, context))[0]
  const session = resume ? await repo.open(metadata, context) : await repo.create({ cwd: '/workspace' }, context)
  const faux = fauxProvider()
  const models = createModels()
  models.setProvider(faux.provider)
  const receipts = {}
  let calls = 0
  const definitions = await editor.listTools()
  const tools = definitions.map(({ name, description, inputSchema, annotations }) => ({
    name, label: annotations.title, description, parameters: inputSchema, replay: 'never', executionMode: 'sequential',
    async execute(_id, input, _update, _toolContext, _invocation, context) {
      calls++
      const result = await editor.callTool(name, input, { signal: context.abortSignal })
      if (result.isError) throw new Error(JSON.stringify(result.content))
      receipts[name] = result
      return { content: result.content, details: result.structuredContent ?? {} }
    }
  }))
  const { harness, open } = await AgentHarness.create({ session, models, model: faux.getModel(),
    thinkingLevel: 'high', toolExecution: 'sequential', tools }, context)
  const lane = await harness.lane('main', context)
  try {
    if (!resume) {
      await harness.setName('Browser session', context)
      await lane.setThinkingLevel('max', context)
      const call = (name, input) => fauxAssistantMessage(fauxToolCall(name, input), { stopReason: 'toolUse' })
      faux.setResponses([
        call('tylina_read_file', { file: 'main.typ' }),
        () => call('tylina_write_file', { file: 'main.typ', contents: edited,
          expectedSha256: receipts.tylina_read_file.structuredContent.sha256 }),
        call('tylina_validate_document', {}),
        call('tylina_render_page', { page: 1, ppi: 48 }),
        fauxAssistantMessage('Edited, compiled and rendered the document.')
      ])
      const run = await lane.prompt('Edit the document, validate it and render the first page.', undefined, context)
      if (!run.ok) throw run.error
      if (run.value.status !== 'completed') throw new Error(`Pi did not complete: ${JSON.stringify(run)}`)
    }
    const workspace = await editor.getWorkspace()
    if (workspace.files['main.typ'] !== edited) throw new Error('Document edit did not survive')
    const result = { open, name: await harness.getName(context), effort: await lane.getThinkingLevel(context),
      entries: await lane.findEntries(undefined, context), modelCalls: faux.state.callCount, toolCalls: calls,
      appends: faults.appends, bytes: faults.bytes, toolCount: definitions.length, source: workspace.files['main.typ'],
      validation: receipts.tylina_validate_document?.structuredContent,
      rendered: receipts.tylina_render_page?.content.some((item) => item.type === 'image' && item.mimeType === 'image/png') }
    document.querySelector('#status').textContent = resume ? 'Restored session: no model or tool calls' : 'Pi edited, compiled and rendered the document'
    return result
  } finally { await harness.close(context); await repo.close(context); editor.dispose() }
}

export async function verifyFailedCheckpoint() {
  const { fs, faults } = await createProbeFileSystem()
  const repo = new JsonlSessionRepo({ fileSystem: fs, sessionsRoot: '/faults' })
  const session = await repo.create({ cwd: '/workspace' }, context)
  const faux = fauxProvider()
  const models = createModels()
  models.setProvider(faux.provider)
  const { harness } = await AgentHarness.create({ session, models, model: faux.getModel() }, context)
  const lane = await harness.lane('main', context)
  faults.writes = true
  let failure
  try { await lane.prompt('Must not reach the model before persistence.', undefined, context) }
  catch (error) { failure = String(error) }
  finally {
    faults.writes = false
    await harness.close(context).catch(() => undefined)
    await repo.close(context)
  }
  return { failure, modelCalls: faux.state.callCount }
}
