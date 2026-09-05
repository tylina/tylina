// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type {
  SourceToolState
} from '../../../../../packages/editor/src/editor-tools/use-source-tool-transaction'
import {
  createDefaultPackagePrefixModel
} from '../../../../../packages/editor/src/package-tools/model'
import {
  PackagePrefixModal,
  TheoremSetupModal
} from '../../../../../packages/editor/src/package-tools/ui'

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
    const onPreviewOnBlankDocumentChange = vi.fn()

    act(() => root.render(
      <TheoremSetupModal
        isOpen
        mode="setup"
        blockKind="theorem"
        numbered
        variant="fancy"
        isInspecting
        state={readyState()}
        inspectionError={null}
        previewOnBlankDocument={false}
        onBlockKindChange={onBlockKindChange}
        onNumberedChange={onNumberedChange}
        onVariantChange={onVariantChange}
        onPreviewOnBlankDocumentChange={onPreviewOnBlankDocumentChange}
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
    expect(Array.from(styleButtons).map((button) =>
      button.querySelector('svg')?.getAttribute('data-theorion-variant-icon')
    )).toEqual(['simple', 'fancy', 'rainbow', 'clouds'])
    expect(container.querySelector('.theoremSelectionSummary .mathEditorSpinner'))
      .not.toBeNull()
    expect(
      container.querySelector<HTMLButtonElement>('.packageToolFooter .isPrimary')?.disabled
    ).toBe(false)
    act(() => styleButtons[2].click())
    expect(onVariantChange).toHaveBeenCalledWith('rainbow')

    const resultTabs = container.querySelectorAll<HTMLButtonElement>(
      '.editorToolResultTabs [role="tab"]'
    )
    expect(Array.from(resultTabs).map((tab) => tab.textContent)).toEqual([
      'Preview',
      'Source'
    ])
    act(() => resultTabs[1].click())
    expect(container.querySelector('.theoremSource')?.textContent).toContain(
      '#theorem[Theorem][Content]'
    )

    const blankDocument = container.querySelector<HTMLInputElement>(
      '.editorToolBlankDocumentOption input'
    )
    act(() => blankDocument?.click())
    expect(onPreviewOnBlankDocumentChange).toHaveBeenCalledWith(true)
  })
})

describe('Package Preamble UI', () => {
  test('uses package-specific catalog icons and the shared preview controls', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    unmount = () => root.unmount()
    const onChange = vi.fn()
    const onPreviewOnBlankDocumentChange = vi.fn()

    act(() => root.render(
      <PackagePrefixModal
        isOpen
        model={createDefaultPackagePrefixModel()}
        state={readyState()}
        previewOnBlankDocument={false}
        onChange={onChange}
        onPreviewOnBlankDocumentChange={onPreviewOnBlankDocumentChange}
        onClose={vi.fn()}
        onApply={vi.fn()}
      />
    ))

    expect(Array.from(
      container.querySelectorAll('.packagePrefixCatalog [data-package-prefix-icon]')
    ).map((icon) => icon.getAttribute('data-package-prefix-icon'))).toEqual([
      'cheq',
      'codly',
      'zebraw',
      'theorion',
      'cetz',
      'fletcher',
      'merman',
      'lovelace'
    ])

    const cheq = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.packagePrefixCatalog button')
    ).find((button) => button.textContent?.includes('Cheq'))!
    act(() => cheq.click())
    expect(onChange).toHaveBeenCalledWith('preset', 'cheq')

    const resultTabs = container.querySelectorAll<HTMLButtonElement>(
      '.packagePrefixResult [role="tab"]'
    )
    expect(Array.from(resultTabs).map((tab) => tab.textContent)).toEqual([
      'Preview',
      'Source'
    ])
    act(() => resultTabs[1].click())
    expect(container.querySelector('.packagePrefixSource')?.textContent)
      .toContain('#theorem[Theorem][Content]')

    const blankDocument = container.querySelector<HTMLInputElement>(
      '.editorToolBlankDocumentOption input'
    )
    act(() => blankDocument?.click())
    expect(onPreviewOnBlankDocumentChange).toHaveBeenCalledWith(true)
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
