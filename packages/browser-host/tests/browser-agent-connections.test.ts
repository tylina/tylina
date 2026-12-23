import { afterEach, expect, test, vi } from 'vitest'
import { createAgentConnections } from '../src/agent/connections'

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

test('removing a connection keeps a recoverable identity, clears keys and cancels its transport', async () => {
  const accounts = setup()
  try {
    const saved = await accounts.api.save(input), connection = accounts.connection(saved.id)
    await accounts.api.remove(saved.id)
    expect(connection.signal.aborted).toBe(true)
    expect(sessionStorage.getItem(`test:agent-key:${saved.id}`)).toBeNull()
    expect(await accounts.api.list()).toMatchObject([{ id: saved.id, archived: true, hasKey: false }])
    expect(() => accounts.connection(saved.id)).toThrow('removed')
    const restored = await accounts.api.save({ ...saved, apiKey: 'new-key' })
    expect(restored).toMatchObject({ id: saved.id, archived: false, hasKey: true })
    expect(accounts.connection(saved.id).apiKey).toBe('new-key')
    expect(JSON.stringify(await accounts.api.list())).not.toContain('new-key')
  } finally { accounts.dispose() }
})

test('another tab removing a connection clears this tab’s key even after a later metadata update', async () => {
  const accounts = setup()
  try {
    const saved = await accounts.api.save(input)
    const archived = JSON.stringify([{ ...saved, archived: true }])
    const event = new Event('storage')
    Object.assign(event, { key: 'test:agent-connections', newValue: archived })
    window.dispatchEvent(event)
    expect(sessionStorage.getItem(`test:agent-key:${saved.id}`)).toBeNull()
    expect((await accounts.api.list())[0].hasKey).toBe(false)
  } finally { accounts.dispose() }
})


test('reasoning protocol and custom effort values persist without credentials in the metadata', async () => {
  const accounts = setup()
  try {
    const saved = await accounts.api.save({ ...input, reasoningApi: 'nested', reasoningLevels: ['economy', 'extended'] })
    expect(accounts.connection(saved.id)).toMatchObject({ reasoningApi: 'nested', reasoningLevels: ['economy', 'extended'] })
    expect(JSON.stringify(await accounts.api.list())).not.toContain(input.apiKey)
  } finally { accounts.dispose() }
})

test('Responses selection is explicit and persisted; switching protocol aborts the old transport', async () => {
  const accounts = setup()
  try {
    const saved = await accounts.api.save(input)
    expect(saved.apiProtocol).toBeUndefined()
    const previous = accounts.connection(saved.id)
    await accounts.api.save({ ...saved, apiProtocol: 'responses' })
    expect(previous.signal.aborted).toBe(true)
    expect(accounts.connection(saved.id)).toMatchObject({ apiProtocol: 'responses', apiKey: input.apiKey })
    expect(JSON.stringify(await accounts.api.list())).not.toContain(input.apiKey)
  } finally { accounts.dispose() }
})

test('opaque continuation identity follows the effective credential rather than the stable connection slot', async () => {
  const accounts = setup()
  const saved = await accounts.api.save({ ...input, apiProtocol: 'responses' })
  const first = accounts.connection(saved.id)
  const generation = first.credentialGeneration
  expect(generation).toMatch(/^[0-9a-f-]{36}$/)
  expect(JSON.stringify(await accounts.api.list())).not.toContain(generation)
  expect(localStorage.getItem('test:agent-connections')).not.toContain(generation)

  await accounts.api.save({ ...saved, name: 'Renamed', apiKey: input.apiKey })
  expect(accounts.connection(saved.id).credentialGeneration).toBe(generation)
  await accounts.api.save({ ...saved, keyStorage: 'browser' })
  expect(accounts.connection(saved.id).credentialGeneration).toBe(generation)
  accounts.dispose()
  const restored = createAgentConnections('test')
  try {
    expect(restored.connection(saved.id).credentialGeneration).toBe(generation)
    await restored.api.save({ ...saved, keyStorage: 'browser', apiKey: 'different-project-key' })
    const replacement = restored.connection(saved.id)
    expect(replacement.id).toBe(saved.id)
    expect(replacement.credentialGeneration).not.toBe(generation)
    expect(replacement.apiKey).toBe('different-project-key')
    await restored.api.forgetKey(saved.id)
    await restored.api.save({ ...saved, keyStorage: 'browser', apiKey: replacement.apiKey })
    const reauthorized = restored.connection(saved.id)
    expect(reauthorized.credentialGeneration).not.toBe(replacement.credentialGeneration)
    await restored.api.remove(saved.id)
    await restored.api.save({ ...saved, keyStorage: 'browser', apiKey: replacement.apiKey })
    expect(restored.connection(saved.id).credentialGeneration).not.toBe(reauthorized.credentialGeneration)
  } finally { restored.dispose() }
})

test('another tab can replace a tab-scoped key without relabeling this tab’s effective key', async () => {
  const accounts = setup()
  try {
    const saved = await accounts.api.save({ ...input, apiProtocol: 'responses' })
    const first = accounts.connection(saved.id)
    const originalTab = sessionStorage
    vi.stubGlobal('sessionStorage', memoryStorage())
    await accounts.api.save({ ...saved, apiKey: 'another-tab-key' })
    const other = accounts.connection(saved.id)
    expect(other.credentialGeneration).not.toBe(first.credentialGeneration)
    vi.stubGlobal('sessionStorage', originalTab)
    expect(accounts.connection(saved.id)).toMatchObject({ apiKey: input.apiKey, credentialGeneration: first.credentialGeneration })
  } finally { accounts.dispose() }
})

test('legacy tab key remains readable, and an explicitly selected Responses connection gets its own generation', async () => {
  const accounts = setup()
  try {
    const saved = await accounts.api.save(input)
    expect(sessionStorage.getItem('test:agent-key:' + saved.id)).toBe(input.apiKey)
    expect(accounts.connection(saved.id).credentialGeneration).toBeUndefined()
    await accounts.api.save({ ...saved, apiProtocol: 'responses' })
    const migrated = accounts.connection(saved.id)
    expect(migrated.apiKey).toBe(input.apiKey)
    expect(migrated.credentialGeneration).toBeTruthy()
  } finally { accounts.dispose() }
})
