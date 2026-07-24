// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type {
  SourceToolState
} from '../../../src/renderer/src/editor-tools/use-source-tool-transaction'
import { TheoremSetupModal } from '../../../src/renderer/src/package-tools/ui'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let unmount: (() => void) | null = null

afterEach(() => {
  act(() => unmount?.())
  document.body.replaceChildren()
  unmount = null
})

describe('Theorion environment UI', () => {
  test('shows every upstream environment family and exposes applicable options', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    unmount = () => root.unmount()
    const onBlockKindChange = vi.fn()
    const onNumberedChange = vi.fn()
    const onVariantChange = vi.fn()

    act(() => root.render(
      <TheoremSetupModal
        isOpen
        mode="setup"
        blockKind="theorem"
        numbered
        variant="fancy"
        state={readyState()}
        inspectionError={null}
        onBlockKindChange={onBlockKindChange}
        onNumberedChange={onNumberedChange}
        onVariantChange={onVariantChange}
        onClose={vi.fn()}
        onApply={vi.fn()}
      />
    ))

    expect(container.querySelectorAll('.theoremKindCatalog button')).toHaveLength(26)
    expect(Array.from(container.querySelectorAll('.theoremKindCatalog h3'))
      .map((node) => node.textContent)).toEqual([
      'Theorem environments',
      'Proof and results',
      'Notes and callouts'
    ])

    const definition = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.theoremKindCatalog button')
    ).find((button) => button.textContent?.includes('Definition'))!
    act(() => definition.click())
    expect(onBlockKindChange).toHaveBeenCalledWith('definition')

    const [, unnumbered] = container.querySelectorAll<HTMLButtonElement>(
      '.theoremCompactOption button'
    )
    act(() => unnumbered.click())
    expect(onNumberedChange).toHaveBeenCalledWith(false)

    const styleButtons = container.querySelectorAll<HTMLButtonElement>(
      '.theoremStyleOption button'
    )
    expect(styleButtons).toHaveLength(4)
    act(() => styleButtons[2].click())
    expect(onVariantChange).toHaveBeenCalledWith('rainbow')
  })
})

function readyState(): SourceToolState {
  return {
    stage: 'ready',
    issue: null,
    draft: {
      filePath: '/workspace/main.typ',
      startOffset: 0,
      endOffset: 0,
      before: '',
      selectionOffset: 0,
      replacement: '#theorem[Theorem][Content]'
    },
    pages: [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }]
  }
}
