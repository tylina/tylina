import { mkdir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { createExecutableInspector, resolveConfiguredExecutable } from '@tylina/node-runtime/executables'
import { createManagedToolRuntime, resolveInstalledUv, type TylinaToolRuntime } from '@tylina/node-runtime/tool-runtime'
import { createStandaloneUvInstaller } from '@tylina/node-runtime/uv-installer'

const preparations = new Map<string, Promise<void>>()

/** Independent CLI/SDK connections sharing a cache must not run competing installers. */
function prepareInOrder<T>(root: string, signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
  signal?.throwIfAborted()
  return new Promise<T>((resolveResult, reject) => {
    const cancelled = () => reject(signal!.reason)
    signal?.addEventListener('abort', cancelled, { once: true })
    const previous = preparations.get(root) ?? Promise.resolve()
    const entry = previous.then(async () => {
      // Only queue waiting rejects early. An active operation waits for its owner to stop.
      signal?.removeEventListener('abort', cancelled)
      try { signal?.throwIfAborted(); resolveResult(await work()) } catch (error) { reject(error) }
    }).finally(() => { if (preparations.get(root) === entry) preparations.delete(root) })
    preparations.set(root, entry)
  })
}

export function createLocalToolRuntime(cacheDirectory = defaultCacheDirectory(),
  createRuntime: (root: string) => TylinaToolRuntime = createRuntimeAt) {
  let runtime: TylinaToolRuntime | undefined
  let closed = false
  return {
    async request(request: { retry?: boolean } = {}, signal?: AbortSignal) {
      signal?.throwIfAborted()
      if (closed) throw new Error('Tool runtime is closed')
      await mkdir(resolve(cacheDirectory), { recursive: true })
      const root = await realpath(resolve(cacheDirectory))
      return prepareInOrder(root, signal, async () => {
        if (closed) throw new Error('Tool runtime is closed')
        const owner = runtime ??= createRuntime(root)
        let stopping: Promise<void> | undefined
        const abort = () => {
          runtime = undefined
          stopping ??= Promise.resolve(owner.dispose())
        }
        signal?.addEventListener('abort', abort, { once: true })
        try {
          signal?.throwIfAborted()
          const result = await owner.request(request)
          signal?.throwIfAborted()
          return result
        } catch (error) {
          signal?.throwIfAborted()
          throw error
        } finally {
          signal?.removeEventListener('abort', abort)
          await stopping
        }
      })
    },
    async dispose() { closed = true; await runtime?.dispose(); runtime = undefined }
  }
}

function createRuntimeAt(root: string): TylinaToolRuntime {
  const inspect = createExecutableInspector(process.platform)
  const canExecute = (path: string) => isAbsolute(path) ? inspect(path) : Promise.resolve(false)
  return createManagedToolRuntime({ runtimeRootPath: root, platform: process.platform, background: false, canExecute,
    resolveSystemUv: () => resolveInstalledUv({ platform: process.platform, env: process.env, homeDirectory: homedir(), canExecute,
      resolveOnPath: () => resolveConfiguredExecutable('uv', { env: process.env, platform: process.platform, canExecute }) }),
    installManagedUv: createStandaloneUvInstaller({ platform: process.platform }) })
}

function defaultCacheDirectory(): string {
  const homeDirectory = homedir()
  const configured = process.platform === 'win32' ? process.env.LOCALAPPDATA : process.env.XDG_CACHE_HOME
  const base = process.platform === 'darwin' ? join(homeDirectory, 'Library', 'Caches')
    : configured && isAbsolute(configured) ? configured
      : process.platform === 'win32' ? join(homeDirectory, 'AppData', 'Local') : join(homeDirectory, '.cache')
  return join(base, 'tylina-sdk', 'tool-runtime')
}
