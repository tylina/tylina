export type DocumentCommandCancellation =
  | 'explicit'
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
}

export class DocumentCommandQueue {
  readonly #schedule: (action: () => void) => void
  #pending: QueuedDocumentCommand[] = []
  #running = false
  #advanceScheduled = false

  constructor(schedule: (action: () => void) => void) {
    this.#schedule = schedule
  }

  enqueue(
    run: (onSettled: () => void) => void,
    cancel?: (reason: DocumentCommandCancellation) => void,
    retention: DocumentCommandRetention = {}
  ): void {
    this.#pending.push({ run, cancel, retention })
    this.#runNext()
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
