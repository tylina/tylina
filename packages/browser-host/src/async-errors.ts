import { translateBrowser } from './locale'

/** Error reporting must not change capability identity or reinterpret an owner's cancellation policy. */
export function reportAsyncErrors<T extends object>(api: T, onError: (error: Error) => void,
  reportsOwnErrors: readonly (keyof T)[] = []): T {
  const methods = new Map<PropertyKey, { value: Function; wrapped: Function }>()
  return new Proxy(api, { get(target, property, receiver) {
    const value = Reflect.get(target, property, receiver)
    if (typeof value !== 'function') return value
    const previous = methods.get(property)
    if (previous?.value === value) return previous.wrapped
    const wrapped = (...args: unknown[]) => {
      const result: unknown = Reflect.apply(value, target, args)
      return result instanceof Promise && !reportsOwnErrors.includes(property as keyof T)
        ? result.catch((error: unknown) => {
          onError(error instanceof Error && error.name === 'QuotaExceededError'
            ? new Error(translateBrowser('storageFull'), { cause: error })
            : error instanceof Error ? error : new Error(String(error)))
          throw error
        }) : result
    }
    methods.set(property, { value, wrapped })
    return wrapped
  } })
}
