import { expect, test } from 'vitest'
import { browserModelRequest, browserSessionConfig, supportsReasoningEffort } from '../../../../packages/browser-host/src/agent/session-config'

const connection = { baseUrl: 'https://api.deepseek.com/v1/', thinking: 'default' as const }
const model = 'deepseek-v4-flash'
test('only documented provider model capabilities publish effort controls', () => {
  const options = browserSessionConfig(connection, { model }, [model])
  expect(options[1]).toMatchObject({ id: 'reasoning_effort', category: 'thought_level', currentValue: 'default' })
  for (const baseUrl of ['https://api.deepseek.com.untrusted.example', 'https://another-provider.example', 'https://api.deepseek.com/unknown']) {
    expect(supportsReasoningEffort(baseUrl, model)).toBe(false)
    expect(browserSessionConfig({ baseUrl }, { model }, [model])).toHaveLength(1)
  }
  expect(supportsReasoningEffort(connection.baseUrl, 'deepseek-v4-flash-unknown')).toBe(false)
})
test('effort overrides enable thinking explicitly; off and defaults have distinct wire meanings', () => {
  for (const effort of ['low', 'high', 'max'] as const) {
    expect(browserModelRequest({ ...connection, thinking: 'disabled' }, { model, reasoningEffort: effort }))
      .toEqual({ model, thinking: { type: 'enabled' }, reasoning_effort: effort })
  }
  expect(browserModelRequest(connection, { model, reasoningEffort: 'none' })).toEqual({ model, thinking: { type: 'disabled' } })
  expect(browserModelRequest(connection, { model })).toEqual({ model })
  expect(browserModelRequest({ ...connection, thinking: 'disabled' }, { model, reasoningEffort: 'default' }))
    .toEqual({ model, thinking: { type: 'disabled' } })
  expect(browserModelRequest(connection, { model: 'other-model', reasoningEffort: 'max' })).toEqual({ model: 'other-model' })
})

test('the official deepseek-flash model exposes effort independently of harness choices', () => {
  const model = 'deepseek-flash'
  const options = browserSessionConfig(connection, { model }, [model], { canChange: true })
  expect(options.map((option) => option.id)).toEqual(['model', 'reasoning_effort', 'harness'])
  expect(browserModelRequest(connection, { model, reasoningEffort: 'max' }))
    .toEqual({ model, thinking: { type: 'enabled' }, reasoning_effort: 'max' })
  expect(supportsReasoningEffort('https://another-provider.example', model)).toBe(false)
})


test.each(['deepseek-flash', 'deepseek-v4-pro', 'custom-model'])('model %s does not restrict harnesses or model discovery', (model) => {
  const models = ['deepseek-flash', 'deepseek-v4-pro', 'custom-model']
  for (const baseUrl of [connection.baseUrl, 'https://custom-provider.example/v1']) {
    for (const harness of ['pi', 'ai-sdk'] as const) {
      const options = browserSessionConfig({ baseUrl }, { model, harness }, models, { canChange: true })
      expect(options.find((option) => option.id === 'harness')).toMatchObject({ currentValue: harness,
        options: [expect.objectContaining({ value: 'pi' }), expect.objectContaining({ value: 'ai-sdk' })] })
      expect(options[0]).toMatchObject({ options: models.map((value) => expect.objectContaining({ value })) })
      const existing = browserSessionConfig({ baseUrl }, { model, harness }, models, { canChange: false })
      expect(existing.find((option) => option.id === 'harness')).toMatchObject({ currentValue: harness,
        options: [expect.objectContaining({ value: harness })] })
    }
  }
})
