// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  getTylinaMonacoWorkspaceEditBridge,
  initializeTylinaMonacoServices
} from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import { getMonacoBulkEditService } from '../../../../../../packages/editor/src/editor/source-repository/monaco-private'

afterEach(() => {
  getTylinaMonacoWorkspaceEditBridge().unbind()
})

describe('MonacoWorkspaceEditBridge', () => {
  test('installs the late-bound bridge before Monaco resolves the bulk edit service', async () => {
    const bridge = initializeTylinaMonacoServices()
    const handler = vi.fn(async () => ({ ariaSummary: 'Applied one edit', isApplied: true }))
    bridge.bind(handler)

    const service = getMonacoBulkEditService()
    const result = await service.apply([{ edit: 'value' }], { source: 'test' })

    expect(service).toBe(bridge)
    expect(result).toEqual({ ariaSummary: 'Applied one edit', isApplied: true })
    expect(handler).toHaveBeenCalledWith([{ edit: 'value' }], { source: 'test' })
  })

  test('reuses one service identity and fails closed while no repository is bound', async () => {
    const first = initializeTylinaMonacoServices()
    const second = initializeTylinaMonacoServices()

    expect(second).toBe(first)
    await expect(first.apply([], undefined)).rejects.toThrow('no active source repository')
  })
})
