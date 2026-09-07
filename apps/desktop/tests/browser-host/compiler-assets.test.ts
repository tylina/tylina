import { beforeEach, expect, test, vi } from 'vitest'
import { CompilerAssets } from '../../../../packages/wasm-runtime/src/compiler-assets'

const fixture = vi.hoisted(() => ({
  missing: [] as string[], installed: [] as string[],
  loads: [] as Array<{ validate(bytes: Uint8Array): void; resolve(): void; reject(error: Error): void }>
}))
vi.mock('../../../../packages/wasm-runtime/generated/asset-urls.js', () => ({
  default: vi.fn(), manifestUrl: '', wasmUrl: '',
  fontUrls: Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map(id => [id, id])),
  WasmCompiler: class {
    register_font_catalog() {}
    take_missing_fonts() { return fixture.missing.splice(0) }
    take_missing_packages() { return [] }
    install_font(id: string) { fixture.installed.push(id) }
    free() {}
    reset_asset_queries() {}
  }
}))
vi.mock('../../../../packages/wasm-runtime/src/asset-cache', () => ({
  loadAsset: (options: { validate(bytes: Uint8Array): void }) => new Promise<void>((resolve, reject) => {
    fixture.loads.push({ validate: options.validate, resolve, reject })
  })
}))
beforeEach(() => { fixture.missing = ['a', 'b', 'c', 'd', 'e', 'f']; fixture.installed = []; fixture.loads = [] })
const assets = () => new CompilerAssets(fixture.missing.map(id => ({ id, bytes: 1, sha256: '', faces: [] })))
function finish(index: number) { fixture.loads[index].validate(new Uint8Array([1])); fixture.loads[index].resolve() }

test('downloads at most four assets concurrently and reports completed batch items', async () => {
  const runtime = assets(), progress = vi.fn()
  const pending = runtime.resolveMissing(undefined, progress)
  expect(fixture.loads).toHaveLength(4)
  finish(2)
  await vi.waitFor(() => expect(fixture.loads).toHaveLength(5))
  finish(4)
  await vi.waitFor(() => expect(fixture.loads).toHaveLength(6))
  for (const index of [0, 1, 3, 5]) finish(index)
  await expect(pending).resolves.toEqual({ fonts: true, packages: false })
  expect(fixture.installed.sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
  expect(progress.mock.calls.map(([value]) => value.completed)).toEqual([0, 1, 2, 3, 4, 5, 6])
  expect(progress).toHaveBeenLastCalledWith({ phase: 'fonts', completed: 6, total: 6 })
})

test('failure stops admitting downloads and drains active installers before rejecting', async () => {
  const runtime = assets(), publish = vi.fn(), settled = vi.fn()
  const pending = runtime.resolveMissing(publish)
  const checked = expect(pending).rejects.toThrow('download failed')
  void pending.then(settled, settled)
  fixture.loads[0].reject(new Error('download failed'))
  await Promise.resolve(); await Promise.resolve()
  expect(settled).not.toHaveBeenCalled()
  for (const index of [1, 2, 3]) finish(index)
  await checked
  expect(fixture.loads).toHaveLength(4)
  expect(publish).toHaveBeenCalledOnce()
  expect(publish).toHaveBeenCalledWith({ fonts: true, packages: false })
  expect(runtime.recoverFailedQueries()).toBe(true)
})

test('a WASM trap in an active download is not hidden behind an earlier network failure', async () => {
  const { downloadAssets } = await import('../../../../packages/wasm-runtime/src/asset-downloads')
  let trap!: () => void
  const active = new Promise<void>((_resolve, reject) => { trap = () => reject(new WebAssembly.RuntimeError('trapped')) })
  const pending = downloadAssets([async () => { throw new Error('network') }, () => active])
  const checked = expect(pending).rejects.toBeInstanceOf(WebAssembly.RuntimeError)
  await Promise.resolve()
  trap()
  await checked
})
