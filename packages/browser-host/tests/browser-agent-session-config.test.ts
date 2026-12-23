import { expect, test } from 'vitest'
import { modelRequest, modelSessionConfig } from '@tylina/agent-harness/session-config'

const connection = { baseUrl: 'https://api.deepseek.com/v1/', thinking: 'default' as const }
const model = 'deepseek-v4-flash'
test('protocol capabilities do not depend on model names', () => {
  const options = modelSessionConfig(connection, { model }, [model])
  expect(options[1]).toMatchObject({ id: 'reasoning_effort', category: 'thought_level', currentValue: 'default' })
  for (const baseUrl of ['https://api.deepseek.com.untrusted.example', 'https://another-provider.example', 'https://api.deepseek.com/unknown']) {
    expect(modelSessionConfig({ baseUrl }, { model }, [model])).toHaveLength(1)
  }
  expect(modelSessionConfig(connection, { model: 'a-new-api-alias' }, ['a-new-api-alias'])[1]).toHaveProperty('id', 'reasoning_effort')
})
test('effort overrides enable thinking explicitly; off and defaults have distinct wire meanings', () => {
  for (const effort of ['low', 'high', 'max'] as const) {
    expect(modelRequest({ ...connection, thinking: 'disabled' }, { model, reasoningEffort: effort }))
      .toEqual({ model, thinking: { type: 'enabled' }, reasoning_effort: effort })
  }
  expect(modelRequest(connection, { model, reasoningEffort: 'none' })).toEqual({ model, thinking: { type: 'disabled' } })
  expect(modelRequest(connection, { model })).toEqual({ model })
  expect(modelRequest({ ...connection, thinking: 'disabled' }, { model, reasoningEffort: 'default' }))
    .toEqual({ model, thinking: { type: 'disabled' } })
  expect(modelRequest({ ...connection, reasoningApi: 'none' }, { model: 'other-model', reasoningEffort: 'max' })).toEqual({ model: 'other-model' })
})

test('the official deepseek-flash model exposes effort independently of harness choices', () => {
  const model = 'deepseek-flash'
  const options = modelSessionConfig(connection, { model }, [model])
  expect(options.map((option) => option.id)).toEqual(['model', 'reasoning_effort'])
  expect(modelRequest(connection, { model, reasoningEffort: 'max' }))
    .toEqual({ model, thinking: { type: 'enabled' }, reasoning_effort: 'max' })
})


test.each(['deepseek-flash', 'deepseek-v4-pro', 'custom-model'])(
  'model %s remains independent of stored legacy runtime metadata',
  (model) => {
    const models = ['deepseek-flash', 'deepseek-v4-pro', 'custom-model']
    for (const baseUrl of [connection.baseUrl, 'https://custom-provider.example/v1']) {
      for (const harness of ['pi', 'ai-sdk'] as const) {
        const options = modelSessionConfig({ baseUrl }, { model, harness }, models)
        expect(options.some((option) => option.id === 'harness')).toBe(false)
        expect(options[0]).toMatchObject({ options: models.map((value) => expect.objectContaining({ value })) })
      }
    }
  }
)


test('discovered parameters and effort values take precedence over protocol defaults', () => {
  const data = { model: 'arbitrary-alias', reasoningEffort: 'balanced' }
  const info = { id: data.model, parameters: ['reasoning_effort'], efforts: ['balanced', 'thorough'] }
  const options = modelSessionConfig(connection, data, [data.model], info)
  expect(options[1]).toMatchObject({ currentValue: 'balanced', options: [
    expect.objectContaining({ value: 'default' }), expect.objectContaining({ value: 'balanced' }),
    expect.objectContaining({ value: 'thorough' })] })
  expect(modelRequest(connection, data, info)).toEqual({ model: data.model, reasoning_effort: 'balanced' })
  expect(modelSessionConfig(connection, data, [data.model], { id: data.model, parameters: [] })).toHaveLength(1)
  expect(modelRequest(connection, data, { id: data.model, parameters: [] })).toEqual({ model: data.model })
  expect(modelRequest(connection, { ...data, reasoningEffort: 'retired-value' }, info)).toEqual({ model: data.model })
})

test('custom connections can declare their protocol without renaming their models', () => {
  const connection = { baseUrl: 'https://custom.example/v1', thinking: 'default' as const, reasoningApi: 'nested' as const,
    reasoningLevels: ['economy', 'extended'] }
  const data = { model: 'anything', reasoningEffort: 'extended' }
  expect(modelRequest(connection, data)).toEqual({ model: 'anything', reasoning: { effort: 'extended' } })
  expect(modelRequest({ ...connection, reasoningApi: 'none' }, data)).toEqual({ model: 'anything' })
})
