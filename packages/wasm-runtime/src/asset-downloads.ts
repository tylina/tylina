/** Downloads may overlap; all callbacks finish before the compiler can be reused or freed. */
export async function downloadAssets(tasks: Array<() => Promise<void>>): Promise<void> {
  let next = 0
  let failure: { error: unknown } | undefined
  await Promise.all(Array.from({ length: Math.min(4, tasks.length) }, async () => {
    while (!failure && next < tasks.length) {
      const task = tasks[next++]
      try { await task() }
      catch (error) {
        // A later WASM trap must still replace the instance, even after a network error.
        if (!failure || error instanceof WebAssembly.RuntimeError) failure = { error }
      }
    }
  }))
  if (failure) throw failure.error
}
