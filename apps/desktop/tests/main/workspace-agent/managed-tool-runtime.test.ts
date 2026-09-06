import { describe, expect, test, vi } from 'vitest'

import {
  createManagedToolRuntime,
  resolveInstalledUv
} from '../../../src/main/workspace-agent/managed-tool-runtime'

describe('managed tool runtime', () => {
  test('prefers uv from PATH before probing standard install directories', async () => {
    const canExecute = vi.fn(async () => true)

    await expect(resolveInstalledUv({
      platform: 'darwin',
      env: {},
      homeDirectory: '/Users/tester',
      resolveOnPath: vi.fn(async () => '/custom/bin/uv'),
      canExecute
    })).resolves.toBe('/custom/bin/uv')
    expect(canExecute).not.toHaveBeenCalled()
  })

  test('finds the official user installation when a GUI PATH omits it', async () => {
    const canExecute = vi.fn(async (path) => path === '/Users/tester/.local/bin/uv')

    await expect(resolveInstalledUv({
      platform: 'darwin',
      env: { PATH: '/usr/bin:/bin' },
      homeDirectory: '/Users/tester',
      resolveOnPath: vi.fn(async () => null),
      canExecute
    })).resolves.toBe('/Users/tester/.local/bin/uv')
  })

  test('prefers a working system uv without starting an installation', async () => {
    const installManagedUv = vi.fn()
    const runtime = createManagedToolRuntime({
      runtimeRootPath: '/runtime',
      platform: 'darwin',
      resolveSystemUv: vi.fn(async () => '/usr/local/bin/uv'),
      canExecute: vi.fn(async (path) => path === '/usr/local/bin/uv'),
      installManagedUv
    })

    await expect(runtime.request()).resolves.toMatchObject({
      status: 'ready',
      uvExecutable: '/usr/local/bin/uv',
      uvSource: 'system',
      environment: {
        PYTHONDONTWRITEBYTECODE: '1'
      }
    })
    expect(installManagedUv).not.toHaveBeenCalled()
  })

  test('starts one background installation and publishes the managed path', async () => {
    let installed = false
    let finishInstallation: ((value: string) => void) | undefined
    const installation = new Promise<string>((resolve) => {
      finishInstallation = resolve
    })
    const installManagedUv = vi.fn(async () => {
      const path = await installation
      installed = true
      return path
    })
    const canExecute = vi.fn(async (path) => installed && path === '/runtime/uv/uv')
    const runtime = createManagedToolRuntime({
      runtimeRootPath: '/runtime',
      platform: 'darwin',
      resolveSystemUv: vi.fn(async () => null),
      canExecute,
      installManagedUv
    })

    await expect(runtime.request()).resolves.toMatchObject({ status: 'installing' })
    await expect(runtime.request()).resolves.toMatchObject({ status: 'installing' })
    expect(installManagedUv).toHaveBeenCalledOnce()

    finishInstallation?.('/runtime/uv/uv')
    await vi.waitFor(async () => {
      await expect(runtime.request()).resolves.toMatchObject({
        status: 'ready',
        uvExecutable: '/runtime/uv/uv',
        uvSource: 'managed'
      })
    })
  })

  test('does not retry a failed installation unless requested explicitly', async () => {
    let installed = false
    const installManagedUv = vi.fn()
      .mockRejectedValueOnce(new Error('network timeout'))
      .mockImplementationOnce(async () => {
        installed = true
        return '/runtime/uv/uv'
      })
    const runtime = createManagedToolRuntime({
      runtimeRootPath: '/runtime',
      platform: 'linux',
      resolveSystemUv: vi.fn(async () => null),
      canExecute: vi.fn(async (path) => installed && path === '/runtime/uv/uv'),
      installManagedUv
    })

    await expect(runtime.request()).resolves.toMatchObject({ status: 'installing' })
    await vi.waitFor(async () => {
      await expect(runtime.request()).resolves.toMatchObject({
        status: 'failed',
        message: 'network timeout'
      })
    })
    await runtime.request()
    expect(installManagedUv).toHaveBeenCalledOnce()

    await expect(runtime.request({ retry: true }))
      .resolves.toMatchObject({ status: 'installing' })
    await vi.waitFor(async () => {
      await expect(runtime.request()).resolves.toMatchObject({ status: 'ready' })
    })
    expect(installManagedUv).toHaveBeenCalledTimes(2)
  })

  test('rechecks global uv before retrying a failed managed installation', async () => {
    let systemUv: string | null = null
    const installManagedUv = vi.fn().mockRejectedValue(new Error('offline'))
    const runtime = createManagedToolRuntime({
      runtimeRootPath: '/runtime',
      platform: 'darwin',
      resolveSystemUv: vi.fn(async () => systemUv),
      canExecute: vi.fn(async (path) => path === systemUv),
      installManagedUv
    })

    await expect(runtime.request()).resolves.toMatchObject({ status: 'installing' })
    await vi.waitFor(async () => {
      await expect(runtime.request()).resolves.toMatchObject({ status: 'failed' })
    })

    systemUv = '/Users/tester/.local/bin/uv'
    await expect(runtime.request({ retry: true })).resolves.toMatchObject({
      status: 'ready',
      uvExecutable: systemUv,
      uvSource: 'system'
    })
    expect(installManagedUv).toHaveBeenCalledOnce()
  })

  test('disposal aborts and waits for the owned installer to stop', async () => {
    let signal: AbortSignal | undefined
    let finish!: (path: string) => void
    const runtime = createManagedToolRuntime({
      runtimeRootPath: '/runtime', platform: 'linux', resolveSystemUv: async () => null,
      canExecute: async () => false,
      installManagedUv: async (request) => {
        signal = request.signal
        return new Promise<string>((resolve) => { finish = resolve })
      }
    })
    await expect(runtime.request()).resolves.toMatchObject({ status: 'installing' })
    let disposed = false
    const disposal = Promise.resolve(runtime.dispose()).then(() => { disposed = true })
    expect(signal?.aborted).toBe(true)
    await Promise.resolve()
    expect(disposed).toBe(false)
    finish('/runtime/uv/uv')
    await disposal
    expect(disposed).toBe(true)
  })

  test('does not attempt installation on unsupported platforms', async () => {
    const installManagedUv = vi.fn()
    const runtime = createManagedToolRuntime({
      runtimeRootPath: '/runtime',
      platform: 'aix',
      resolveSystemUv: vi.fn(async () => null),
      canExecute: vi.fn(async () => false),
      installManagedUv
    })

    await expect(runtime.request()).resolves.toMatchObject({
      status: 'unavailable',
      retryable: false
    })
    expect(installManagedUv).not.toHaveBeenCalled()
  })
})
