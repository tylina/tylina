import { DEEPSEEK_MODELS } from '@earendil-works/pi-ai/providers/deepseek.models'
import type { Model } from '@earendil-works/pi-ai'

/** Only metadata from the pinned provider catalog enters Pi's model contract. */
export function browserPiModel(id: string, connectionId: string): Model<string> {
  const model = Object.values(DEEPSEEK_MODELS).find((model) => model.id === id)
  if (!model) throw new Error('This model is not supported by the browser Pi harness')
  const { compat: _compat, ...properties } = structuredClone(model)
  return { ...properties, api: 'tylina-browser', provider: `tylina-browser:${connectionId}` }
}
