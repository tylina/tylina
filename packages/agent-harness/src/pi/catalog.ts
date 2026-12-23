import type { Model } from '@earendil-works/pi-ai'

/** The browser transport owns API parameters; Pi only needs a model identity and input shape. */
export function browserPiModel(id: string, connectionId: string, images = false, contextWindow = 0): Model<string> {
  return { id, name: id, api: 'tylina-browser', provider: `tylina-browser:${connectionId}`,
    // No vendor endpoint, capacity or price is inferred from an identifier. The provider uses
    // the current connection and request snapshot. A positive contextWindow is supplied only
    // when the API explicitly advertises one; Pi then owns native compaction and overflow recovery.
    baseUrl: '', reasoning: true, input: images ? ['text', 'image'] : ['text'],
    contextWindow, maxTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
}
