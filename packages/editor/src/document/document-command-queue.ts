export type DocumentCommandCancellation =
  | 'explicit'
  | 'superseded'
  | 'dependency-failed'
  | 'source-lens'

export interface DocumentCommandRetention {
  dependencyFailure?: boolean
  sourceLens?: boolean
}

interface QueuedDocumentCommand {
  run(onSettled: () => void): void
  cancel?(reason: DocumentCommandCancellation): void
  retention: DocumentCommandRetention
  coalesceKey?: string
}

export class DocumentCommandQueue {
  readonly #schedule: (action: () => void) => void
  #pending: QueuedDocumentCommand[] = []
  #running = false
  #advanceScheduled = false
  #listeners = new Set<() => void>()

  readonly isPending = (): boolean => this.#running || this.#pending.length > 0
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }
  #changed(): void { this.#listeners.forEach((listener) => listener()) }

  constructor(schedule: (action: () => void) => void) {
    this.#schedule = schedule
  }

  enqueue(
    run: (onSettled: () => void) => void,
    cancel?: (reason: DocumentCommandCancellation) => void,
    retention: DocumentCommandRetention = {},
    coalesceKey?: string
  ): void {
    // Input and navigation commands form barriers: never replace a pointer
    // whose resolved position is needed by already accepted input.
    if (coalesceKey) {
      while (this.#pending.at(-1)?.coalesceKey === coalesceKey) {
        this.#pending.pop()?.cancel?.('superseded')
      }
    }
    this.#pending.push({ run, cancel, retention, coalesceKey })
    this.#runNext()
    this.#changed()
  }

  run<T>(action: () => T | Promise<T>, coalesceKey?: string): Promise<T> {
    return new Promise<T>((resolve, reject) => this.enqueue((settled) => {
      try {
        Promise.resolve(action()).then(resolve, reject).finally(settled)
      } catch (error) { reject(error); settled() }
    }, (reason) => reject(new Error(`Document command cancelled: ${reason}`)), {}, coalesceKey))
  }

  cancelPending(reason: DocumentCommandCancellation = 'explicit'): void {
    const pending = this.#pending
    this.#pending = []
    for (const command of pending) {
      if (
        (reason === 'dependency-failed' && command.retention.dependencyFailure) ||
        (reason === 'source-lens' && command.retention.sourceLens)
      ) {
        this.#pending.push(command)
      } else {
        command.cancel?.(reason)
      }
    }
    this.#changed()
  }

  #runNext = (): void => {
    if (this.#running || this.#advanceScheduled) return
    const command = this.#pending.shift()
    if (!command) return

    this.#running = true
    let settled = false
    const settle = (): void => {
      if (settled) return
      settled = true
      this.#running = false
      this.#advanceScheduled = true
      this.#changed()
      this.#schedule(() => {
        this.#advanceScheduled = false
        this.#runNext()
      })
    }
    try {
      command.run(settle)
    } catch {
      settle()
    }
  }
}
