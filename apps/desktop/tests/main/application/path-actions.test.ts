import { describe, expect, test, vi } from 'vitest'

import { createHostPathActions } from '../../../src/main/application/path-actions'

describe('host path actions', () => {
  test('opens macOS Finder information for a path', async () => {
    const run = vi.fn(async () => undefined)
    const revealPath = vi.fn(async () => undefined)
    const actions = createHostPathActions({
      platform: 'darwin',
      revealPath,
      openPath: async () => undefined,
      run
    })

    await actions.showPathInfo('/project/main.pdf')

    expect(run).toHaveBeenCalledWith(
      'osascript',
      expect.arrayContaining(['/project/main.pdf'])
    )
    expect(revealPath).not.toHaveBeenCalled()
  })

  test('falls back to reveal when a platform properties command fails', async () => {
    const revealPath = vi.fn(async () => undefined)
    const actions = createHostPathActions({
      platform: 'win32',
      revealPath,
      openPath: async () => undefined,
      run: async () => {
        throw new Error('host command failed')
      }
    })

    await actions.showPathInfo('C:\\project\\main.pdf')

    expect(revealPath).toHaveBeenCalledWith('C:\\project\\main.pdf')
  })

  test('uses the operating system default application for open', async () => {
    const openPath = vi.fn(async () => undefined)
    const actions = createHostPathActions({
      platform: 'linux',
      revealPath: async () => undefined,
      openPath
    })

    await actions.openPath('/project/main.pdf')

    expect(openPath).toHaveBeenCalledWith('/project/main.pdf')
  })
})
