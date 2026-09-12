import { expect, test, vi } from 'vitest'
const invoke = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ ipcRenderer: { invoke } }))
import { invokeWorkspaceOperation } from '../../../src/preload/workspace-operation'

test('unwraps only the current IPC channel while preserving the actual failure and cause', async () => {
  const original = new Error("Error invoking remote method 'import': Error: Destination exists")
  invoke.mockRejectedValueOnce(original)
  const error = await invokeWorkspaceOperation('import', {}).catch(error => error)
  if (!(error instanceof Error)) throw new Error('Expected the IPC operation to fail with an Error')
  expect(error.message).toBe('Destination exists')
  expect(error.cause).toBe(original)
  const other = new Error("Error invoking remote method 'another-channel': Error: Failure")
  invoke.mockRejectedValueOnce(other)
  await expect(invokeWorkspaceOperation('import', {})).rejects.toBe(other)
})

test('successful and null receipts pass through without fabrication', async () => {
  const result = { rootPath: '/project' }
  invoke.mockResolvedValueOnce(result).mockResolvedValueOnce(null)
  expect(await invokeWorkspaceOperation('import', {})).toBe(result)
  expect(await invokeWorkspaceOperation('import', {})).toBeNull()
})

test('unwraps workspace errors through an injected renderer transport', async () => {
  const transport = {
    invoke: vi.fn().mockRejectedValue(new Error(
      "Error invoking remote method 'tylina:workspace-git:open-branch': Error: Commit or discard workspace changes before switching branches."
    ))
  }
  await expect(invokeWorkspaceOperation('tylina:workspace-git:open-branch', {}, transport))
    .rejects.toThrow('Commit or discard workspace changes before switching branches.')
})
