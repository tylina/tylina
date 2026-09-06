import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { startAgentApi } from './fixtures/agent-api'

const fixture = `/@fs/${fileURLToPath(new URL('./fixtures/agent-workspace.ts', import.meta.url))}`
const storage = `/@fs/${fileURLToPath(new URL('../../../../packages/browser-host/src/agent/storage.ts', import.meta.url))}`
async function mount(page: Page) {
  await page.route('**/src/main.ts', (route) => route.fulfill({ contentType: 'text/javascript',
    body: `import { mount } from ${JSON.stringify(fixture)}; await mount()` }))
  await page.goto('/')
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
}
test('a second tab cannot prompt, reconfigure, repair or delete a running conversation; closing the owner releases it', async ({ page, context }) => {
  test.setTimeout(90_000)
  const api = await startAgentApi(() => ({ text: 'Continued after the owning tab closed.' }))
  const second = await context.newPage()
  try {
    await mount(page)
    const first = await page.evaluate(async ({ fixture, url }) => {
      const { agent, snapshot } = await import(fixture)
      const connection = await agent().modelConnections.save({ id: null, name: 'Concurrent model', baseUrl: url,
        model: 'fixture-model', images: false, thinking: 'default', keyStorage: 'browser', apiKey: 'test-user-key' })
      return agent().create({ workspaceRootPath: snapshot().rootPath, agentId: connection.id })
    }, { fixture, url: `${api.baseUrl}concurrent/` })
    await mount(second)
    const restored = await second.evaluate(async ({ fixture, first }) => (await import(fixture)).agent().savedSessions.open({
      workspaceRootPath: first.workspaceRootPath, agentSessionId: first.agentSessionId }), { fixture, first })
    expect(restored.status).toBe('restored')
    api.stallNext()
    await page.evaluate(async ({ fixture, first }) => {
      const task = (await import(fixture)).agent().prompt({ sessionId: first.id, prompt: 'A request owned by the first tab.', attachments: [] })
      Object.assign(window, { agentTask: task.catch((error: Error) => error.message) })
    }, { fixture, first })
    await expect.poll(() => api.requests.length).toBe(1)
    const read = () => second.evaluate(async ({ storage, first }) => {
      const store = (await import(storage)).createAgentSessionStorage('tylina-workspaces')
      try { return await store.read(first.agentSessionId) } finally { store.dispose() }
    }, { storage, first })
    const before = await read()
    expect(before.outcome.status).toBe('running')
    const failures = await second.evaluate(async ({ fixture, first, restored }) => {
      const agent = (await import(fixture)).agent(), id = restored.descriptor.id
      const attempt = (operation: () => Promise<unknown>) => operation().then(() => 'unexpected success', (error: Error) => error.message)
      const prompt = await attempt(() => agent.prompt({ sessionId: id, prompt: 'Must not reach the model.', attachments: [] }))
      const config = await attempt(() => agent.setConfigOption({ sessionId: id, configId: 'model', value: 'fixture-model' }))
      await agent.close({ sessionId: id })
      const request = { workspaceRootPath: first.workspaceRootPath, agentSessionId: first.agentSessionId }
      const recovery = await attempt(() => agent.savedSessions.open(request))
      const deletion = await attempt(() => agent.savedSessions.remove(request))
      return [prompt, config, recovery, deletion]
    }, { fixture, first, restored })
    for (const failure of failures) expect(failure).toContain('busy in another tab')
    expect(await read()).toEqual(before)
    expect(api.requests).toHaveLength(1)
    await page.close()
    await expect.poll(() => api.cancelled()).toBe(true)
    const resumed = await second.evaluate(async ({ fixture, first }) => (await import(fixture)).agent().savedSessions.open({
      workspaceRootPath: first.workspaceRootPath, agentSessionId: first.agentSessionId }), { fixture, first })
    expect(resumed.status).toBe('restored')
    expect((await read()).outcome.error).toContain('interrupted')
    expect(api.requests).toHaveLength(1)
    await second.evaluate(async ({ fixture, resumed }) => (await import(fixture)).agent().prompt({
      sessionId: resumed.descriptor.id, prompt: 'Continue explicitly.', attachments: [] }), { fixture, resumed })
    expect(api.requests).toHaveLength(2)
    expect((await read()).outcome.status).toBe('completed')
  } finally { await second.close(); await api.close() }
})
