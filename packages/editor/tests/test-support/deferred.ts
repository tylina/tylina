export function createDeferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
} {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve
  })
  return { promise, resolve }
}
