import { PROTOCOL_VERSION, agent, ndJsonStream } from '@agentclientprotocol/sdk'
import { readFile, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
let id, cwd
const file = path => join(path, '.upgrade-fixture-history.json')
const read = async path => JSON.parse(await readFile(file(path), 'utf8').catch(() => '[]'))
const notify = (context, sessionId, text) => context.client.notify('session/update', { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } })
agent({ name: 'upgrade-persistence-fixture' })
  .onRequest('initialize', () => ({ protocolVersion: PROTOCOL_VERSION, agentCapabilities: { loadSession: true, sessionCapabilities: { list: {} } } }))
  .onRequest('session/new', ({ params }) => { id = randomUUID(); cwd = params.cwd; return { sessionId: id, configOptions: [] } })
  .onRequest('session/list', async ({ params }) => ({ sessions: (await read(params.cwd)).map(row => ({ sessionId: row.id, cwd: params.cwd, title: row.prompt, updatedAt: row.updatedAt })) }))
  .onRequest('session/load', async context => {
    cwd = context.params.cwd; id = context.params.sessionId
    const row = (await read(cwd)).find(row => row.id === id)
    if (!row) throw Error('Unknown fixture session')
    await notify(context, id, row.answer)
    return { configOptions: [] }
  })
  .onRequest('session/prompt', async context => {
    const prompt = context.params.prompt.filter(p => p.type === 'text').map(p => p.text).join(' ')
    if (context.params.sessionId !== id) throw Error('Wrong session')
    const answer = 'Persisted external Agent fixture answer.'
    const rows = await read(cwd)
    rows.push({ id, prompt, answer, updatedAt: new Date().toISOString() })
    await writeFile(file(cwd), JSON.stringify(rows))
    await notify(context, id, answer)
    return { stopReason: 'end_turn' }
  })
  .connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)))
