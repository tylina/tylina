import { createRequestCancellationScope } from '@tylina/editor-host/request-cancellation'

interface Sender {
  isDestroyed(): boolean
  once(event: 'destroyed', listener: () => void): unknown
}

/** Request IDs are local to a WebContents: another renderer cannot cancel its requests. */
export function createEngineRequestCancellation() {
  const senders = new WeakMap<Sender, ReturnType<typeof createRequestCancellationScope>>()
  function scope(event: unknown) {
    const sender = (event as { sender?: Sender })?.sender
    if (!sender || sender.isDestroyed()) throw new Error('Engine request sender is unavailable')
    let owner = senders.get(sender)
    if (!owner) {
      owner = createRequestCancellationScope()
      senders.set(sender, owner)
      sender.once('destroyed', () => { owner!.dispose(); senders.delete(sender) })
    }
    return owner
  }
  return {
    run<T>(event: unknown, requestId: string | undefined, action: (signal?: AbortSignal) => Promise<T>) {
      return requestId === undefined ? action() : scope(event).run(requestId, action)
    },
    cancel(event: unknown, requestId: string) { return scope(event).cancel(requestId) }
  }
}
