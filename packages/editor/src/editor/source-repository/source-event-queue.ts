/** Serial synchronous delivery, including edits made by a subscriber while receiving an earlier revision. */
export class SourceEventQueue<T> {
  readonly subscribers = new Set<(event: T) => void>()
  readonly pending: T[] = []
  #publishing = false

  flush(): void {
    if (this.#publishing) return
    this.#publishing = true
    try {
      while (this.pending.length) {
        const event = this.pending.shift()!
        for (const subscriber of [...this.subscribers]) {
          if (this.subscribers.has(subscriber)) subscriber(event)
        }
      }
    } finally { this.#publishing = false }
  }

  dispose(): void { this.subscribers.clear(); this.pending.length = 0 }
}
