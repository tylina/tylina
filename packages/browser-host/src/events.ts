export function createEvent<T = void>() {
  const listeners = new Set<(value: T) => void>()
  return {
    subscribe(handler: (value: T) => void) { listeners.add(handler); return () => { listeners.delete(handler) } },
    emit(value: T) { for (const listener of listeners) listener(value) },
    clear() { listeners.clear() }
  }
}
