import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

import { describe, expect, test, vi } from 'vitest'

const exportModuleUrl = pathToFileURL(
  resolve(process.cwd(), '../../packages/editor/public/quiver/tylina-export.mjs')
).href

describe('Tylina Quiver Fletcher export', () => {
  test('converts semantic cell labels for Fletcher and restores the live KaTeX model', async () => {
    const { exportTylinaFletcher } = await import(exportModuleUrl)
    const cells = [{ label: '\\bullet' }, { label: '\\frac{a}{b}' }, { label: '' }]
    const quiver = {
      all_cells: () => cells,
      export: vi.fn(() => ({
        data: cells.map((cell) => cell.label).join('|'),
        metadata: {}
      }))
    }

    const result = exportTylinaFletcher(
      quiver,
      {},
      {},
      {},
      (label: string) => label === '\\bullet' ? 'bullet' : 'a/b'
    )

    expect(result.data).toBe('bullet|a/b|')
    expect(cells.map((cell) => cell.label)).toEqual(['\\bullet', '\\frac{a}{b}', ''])
  })

  test('restores every converted label when conversion fails', async () => {
    const { exportTylinaFletcher } = await import(exportModuleUrl)
    const cells = [{ label: 'A' }, { label: 'B' }]
    const quiver = {
      all_cells: () => cells,
      export: vi.fn()
    }

    expect(() => exportTylinaFletcher(
      quiver,
      {},
      {},
      {},
      (label: string) => {
        if (label === 'B') throw new Error('unsupported label')
        return 'converted-A'
      }
    )).toThrow('unsupported label')
    expect(cells.map((cell) => cell.label)).toEqual(['A', 'B'])
    expect(quiver.export).not.toHaveBeenCalled()
  })
})
