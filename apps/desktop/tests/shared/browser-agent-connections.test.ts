import { afterEach, expect, test, vi } from 'vitest'
import { createAgentConnections } from '../../../../packages/browser-host/src/agent/connections'

function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return { get length() { return data.size }, key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value) },
    removeItem: (key) => { data.delete(key) }, clear: () => data.clear() }
}
const input = { id: null, name: 'My model', baseUrl: 'https://api.deepseek.com', model: 'model-returned-by-api',
  images: false, thinking: 'default' as const, keyStorage: 'tab' as const, apiKey: 'test-user-key' }
function setup() {
  vi.stubGlobal('window', new EventTarget()); vi.stubGlobal('localStorage', memoryStorage()); vi.stubGlobal('sessionStorage', memoryStorage())
  return createAgentConnections('test')
}
afterEach(() => vi.unstubAllGlobals())

test('keys remain write-only outside metadata; a new tab must reconnect and model changes cancel the old transport', async () => {
  const accounts = setup()
  try {
    const saved = await accounts.api.save(input)
    expect(saved).toMatchObject({ hasKey: true, baseUrl: 'https://api.deepseek.com/', model: input.model })
    expect(JSON.stringify(await accounts.api.list())).not.toContain(input.apiKey)
    expect(localStorage.getItem('test:agent-connections')).not.toContain(input.apiKey)
    const previous = accounts.connection(saved.id)
    expect(previous.apiKey).toBe(input.apiKey)
    await accounts.api.save({ ...saved, model: 'another-model' })
    expect(previous.signal.aborted).toBe(true)
    expect(accounts.connection(saved.id).apiKey).toBe(input.apiKey)
    sessionStorage.clear()
    expect((await accounts.api.list())[0].hasKey).toBe(false)
    expect(() => accounts.connection(saved.id)).toThrow('Enter a valid API key')
  } finally { accounts.dispose() }
})

test('a retained credential cannot move to another API; explicit browser storage and forgetting keys survive reload', async () => {
  const accounts = setup()
  const saved = await accounts.api.save(input)
  await expect(accounts.api.save({ ...saved, baseUrl: 'https://unrelated.example/' })).rejects.toThrow('Enter a key for this API')
  await accounts.api.save({ ...saved, keyStorage: 'browser' })
  expect(sessionStorage.length).toBe(0)
  accounts.dispose()
  const restored = createAgentConnections('test')
  try {
    expect(restored.connection(saved.id).apiKey).toBe(input.apiKey)
    const connection = restored.connection(saved.id)
    await restored.api.forgetKey(saved.id)
    expect(connection.signal.aborted).toBe(true)
    expect((await restored.api.list())[0]).toMatchObject({ model: input.model, hasKey: false })
    expect(localStorage.getItem(`test:agent-key:${saved.id}`)).toBeNull()
  } finally { restored.dispose() }
})

test('forgetting a key cancels retained-key model discovery and disposal cancels draft probes', async () => {
  setup().dispose()
  const signals: AbortSignal[] = []
  const accounts = createAgentConnections('probes', {
    models: vi.fn(async (_connection, signal) => { signals.push(signal!); return ['fixture-model'] }), complete: vi.fn()
  })
  const saved = await accounts.api.save(input)
  await accounts.api.models({ id: saved.id, baseUrl: input.baseUrl })
  expect(signals[0].aborted).toBe(false)
  await accounts.api.forgetKey(saved.id)
  expect(signals[0].aborted).toBe(true)
  await accounts.api.models({ baseUrl: input.baseUrl, apiKey: input.apiKey })
  accounts.dispose()
  expect(signals[1].aborted).toBe(true)
})
