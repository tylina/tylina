export type PendingSourceLensAction = () => unknown

export interface PendingSourceLensActionQueue<TOwner extends object> {
  enqueue(owner: TOwner, action: PendingSourceLensAction): void
  take(owner: TOwner | null): PendingSourceLensAction[]
  discard(owner: TOwner | null): void
}

export function createPendingSourceLensActionQueue<
  TOwner extends object
>(): PendingSourceLensActionQueue<TOwner> {
  let currentOwner: TOwner | null = null
  let actions: PendingSourceLensAction[] = []

  const clear = (): void => {
    currentOwner = null
    actions = []
  }

  return {
    enqueue(owner, action) {
      if (currentOwner && currentOwner !== owner) clear()
      currentOwner = owner
      actions.push(action)
    },
    take(owner) {
      if (!owner || currentOwner !== owner) return []
      const taken = actions
      clear()
      return taken
    },
    discard(owner) {
      if (owner && currentOwner !== owner) return
      clear()
    }
  }
}

export function schedulePendingSourceLensActions(
  actions: readonly PendingSourceLensAction[]
): void {
  if (actions.length === 0) return
  window.setTimeout(() => {
    for (const action of actions) {
      try {
        action()
      } catch {
        // A stale UI command must not prevent the remaining queued actions.
      }
    }
  }, 0)
}
