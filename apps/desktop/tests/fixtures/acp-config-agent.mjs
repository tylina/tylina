import { PROTOCOL_VERSION, agent, ndJsonStream } from '@agentclientprotocol/sdk'
import { Readable, Writable } from 'node:stream'

const options = [
  { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'model-a',
    options: [{ value: 'model-a', name: 'Document model A' }, { value: 'model-b', name: 'Document model B' }] },
  { id: 'effort', name: 'Reasoning effort', category: 'thought_level', type: 'select', currentValue: 'high',
    description: 'Choose how much reasoning to use for the next response.',
    options: [{ value: 'high', name: 'High' }, { value: 'max', name: 'Max' }] }
]
agent({ name: 'tylina-config-fixture' })
  .onRequest('initialize', () => ({ protocolVersion: PROTOCOL_VERSION, agentCapabilities: {},
    agentInfo: { name: 'tylina-config-fixture', version: '1.0.0' } }))
  .onRequest('session/new', () => ({ sessionId: 'config-fixture', configOptions: options }))
  .onRequest('session/set_config_option', ({ params }) => {
    const option = options.find((option) => option.id === params.configId)
    if (!option?.options.some((item) => item.value === params.value)) throw new Error('Unknown setting')
    option.currentValue = params.value
    return { configOptions: options }
  })
  .connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)))
