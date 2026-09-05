// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { DocumentSetupModal } from '../../../../../packages/editor/src/document-setup/ui'
import { createDefaultDocumentSetupModel } from '../../../../../packages/editor/src/document-setup/use-document-setup-controller'
import type { SourceToolState } from '../../../../../packages/editor/src/editor-tools/use-source-tool-transaction'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mountedRoots: Array<() => void> = []

afterEach(() => {
  act(() => { for (const unmount of mountedRoots.splice(0)) unmount() })
  document.body.replaceChildren()
})

describe('Document setup UI', () => {
  test('exposes page, typography, paragraph, source, and true preview controls', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mountedRoots.push(() => root.unmount())
    const onPaperChange = vi.fn()
    const onChange = vi.fn()
    const onApply = vi.fn()
    act(() => root.render(<DocumentSetupModal
      isOpen
      model={createDefaultDocumentSetupModel()}
      state={readyState()}
      previewOnBlankDocument={false}
      onChange={onChange}
      onPaperChange={onPaperChange}
      onPreviewOnBlankDocumentChange={vi.fn()}
      onClose={vi.fn()}
      onApply={onApply}
    />))

    expect(container.querySelectorAll('.documentSetupSection')).toHaveLength(3)
    expect(container.querySelector('.documentSetupPreviewPages img')).not.toBeNull()
    expect(container.querySelector('.documentSetupSource')).toBeNull()
    const [, sourceTab] = container.querySelectorAll<HTMLButtonElement>(
      '.editorToolResultTabs [role="tab"]'
    )
    act(() => sourceTab.click())
    expect(container.querySelector('.documentSetupPreviewPages')).toBeNull()
    expect(container.querySelector('.documentSetupSource')?.textContent)
      .toContain('#set page')
    const paperButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.documentSetupPaperList button')
    )
    act(() => paperButtons[3].click())
    expect(onPaperChange).toHaveBeenCalledWith('presentation16x9')

    const pageNumbers = container.querySelector<HTMLInputElement>(
      '.documentSetupCheck input[type="checkbox"]'
    )!
    act(() => pageNumbers.click())
    expect(onChange).toHaveBeenCalledWith('pageNumbering', true)
    act(() => container.querySelector<HTMLButtonElement>('.documentSetupFooter .isPrimary')!.click())
    expect(onApply).toHaveBeenCalledOnce()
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
      replacement: '#set page(paper: "a4")'
    },
    pages: [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }]
  }
}
