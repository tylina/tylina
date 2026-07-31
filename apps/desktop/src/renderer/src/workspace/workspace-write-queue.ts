export interface WorkspaceWriteQueue {
  run<T>(operation: () => Promise<T>): Promise<T>
  waitForIdle(): Promise<void>
}

export function createWorkspaceWriteQueue(): WorkspaceWriteQueue {
  let tail: Promise<void> = Promise.resolve()

  return {
    run<T>(operation: () => Promise<T>): Promise<T> {
      const result = tail.then(operation)
      tail = result.then(
        () => undefined,
        () => undefined
      )
      return result
    },
    async waitForIdle(): Promise<void> {
      while (true) {
        const pending = tail
        await pending
        if (pending === tail) return
      }
    }
  }
}
